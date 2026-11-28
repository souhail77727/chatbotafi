import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DocumentsService,
  RetrievedChunk,
} from '../documents/documents.service';
import { AiService, ContextSource } from '../ai/ai.service';
import { DatabaseService } from '../database/database.service';
import { AuthUser } from '../auth/auth.decorators';

const MAX_QUESTION_LENGTH = 4000;
const HISTORY_TURNS = 3;

const NO_SOURCE_ANSWER = {
  fr: "Cette information ne figure pas dans la base documentaire de l'AFI disponible pour l'assistant. Je ne peux donc pas vous donner de réponse sourcée. Reformulez votre question, ou adressez-vous au service des marchés ou à l'administrateur juridique de l'AFI.",
  ar: 'هذه المعلومة غير موجودة في القاعدة الوثائقية المتاحة للمساعد بالوكالة العقارية الصناعية، لذلك لا يمكنني تقديم إجابة موثّقة. يرجى إعادة صياغة السؤال أو التوجه إلى مصلحة الصفقات أو المسؤول القانوني بالوكالة.',
};

export interface AnswerSource {
  key: string;
  chunkId: number;
  documentId: number;
  document: string;
  title: string;
  article: string | null;
  content: string;
  score: number;
  sourceType: string;
  sourceTypeLabel: string;
  legalStatus: string;
  legalStatusLabel: string;
  reference: string | null;
  version: string | null;
  sourceUrl: string | null;
  validated: boolean;
}

/**
 * Chat orchestration: the DocuMind RAG flow (question → embedding → Qdrant →
 * context → LLM → answer + sources) with per-user chats, source metadata
 * saved with each turn (audit journal), and error reports.
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private documentsService: DocumentsService,
    private aiService: AiService,
    private databaseService: DatabaseService,
  ) {}

  async getAnswer(user: AuthUser, rawMessage: string, chatId?: number) {
    const message = (rawMessage ?? '').trim();
    if (!message) {
      throw new BadRequestException('Veuillez saisir une question.');
    }
    if (message.length > MAX_QUESTION_LENGTH) {
      throw new BadRequestException(
        `La question est trop longue (${MAX_QUESTION_LENGTH} caractères maximum).`,
      );
    }

    if (chatId) {
      await this.getOwnedChat(user, chatId);
    }
    // A new chat is only created once an answer exists (no empty chats on errors).
    const ensureChat = async (): Promise<number> => {
      if (!chatId) {
        const chat = await this.databaseService.chat.create({
          data: { title: message.substring(0, 60), userId: user.id },
        });
        chatId = chat.id;
      }
      return chatId;
    };

    // 1-7. Retrieval in Qdrant
    let retrieved: RetrievedChunk[];
    try {
      retrieved = (await this.documentsService.searchDocuments(message))
        .results;
    } catch (error: any) {
      this.logger.error(`Retrieval failed: ${error?.message}`);
      throw new ServiceUnavailableException(
        'La base de connaissances est momentanément indisponible (recherche sémantique). Veuillez réessayer dans quelques instants.',
      );
    }

    // No relevant passage: never let the LLM answer from general knowledge.
    if (retrieved.length === 0) {
      const answer = this.isArabic(message)
        ? NO_SOURCE_ANSWER.ar
        : NO_SOURCE_ANSWER.fr;
      const turn = await this.databaseService.conversation.create({
        data: {
          chatId: await ensureChat(),
          question: message,
          answer,
          sources: [],
          noSource: true,
          userId: user.id,
        },
      });
      return {
        answer,
        sources: [],
        chatId,
        conversationId: turn.id,
        noSource: true,
      };
    }

    const sources: AnswerSource[] = retrieved.map((r, i) => ({
      key: `S${i + 1}`,
      chunkId: r.chunkId,
      documentId: r.documentId,
      document: r.document,
      title: r.title,
      article: r.article,
      content: r.content,
      score: Math.round(r.score * 1000) / 1000,
      sourceType: r.sourceType,
      sourceTypeLabel: r.sourceTypeLabel,
      legalStatus: r.legalStatus,
      legalStatusLabel: r.legalStatusLabel,
      reference: r.reference,
      version: r.version,
      sourceUrl: r.sourceUrl,
      validated: r.validated,
    }));

    // 8. Context + question (+ short history for follow-ups) to the LLM
    const history = chatId
      ? await this.databaseService.conversation.findMany({
          where: { chatId, noSource: false },
          orderBy: { createdAt: 'desc' },
          take: HISTORY_TURNS,
          select: { question: true, answer: true },
        })
      : [];

    const answer = await this.aiService.generateAnswer(
      message,
      sources as ContextSource[],
      history.reverse(),
    );

    // 9. Save the turn with its sources (journal) and return
    const turn = await this.databaseService.conversation.create({
      data: {
        chatId: await ensureChat(),
        question: message,
        answer,
        sources: sources as any,
        userId: user.id,
      },
    });

    return {
      answer,
      sources,
      chatId,
      conversationId: turn.id,
      noSource: false,
    };
  }

  createNewChat(user: AuthUser) {
    return this.databaseService.chat.create({
      data: { title: 'Nouvelle conversation', userId: user.id },
    });
  }

  getChats(user: AuthUser) {
    return this.databaseService.chat.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, createdAt: true },
    });
  }

  async getChatHistory(user: AuthUser, chatId: number) {
    await this.getOwnedChat(user, chatId);
    return this.databaseService.conversation.findMany({
      where: { chatId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async deleteChat(user: AuthUser, chatId: number) {
    await this.getOwnedChat(user, chatId);
    return this.databaseService.chat.delete({ where: { id: chatId } });
  }

  getHistory(user: AuthUser) {
    return this.databaseService.conversation.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        chatId: true,
        question: true,
        answer: true,
        noSource: true,
        createdAt: true,
      },
    });
  }

  /** Report an erroneous answer (section XI: signalement et correction). */
  async flagConversation(user: AuthUser, id: number, feedback?: string) {
    const turn = await this.databaseService.conversation.findUnique({
      where: { id },
      include: { chat: { select: { userId: true } } },
    });
    if (!turn) throw new NotFoundException('Échange introuvable.');
    if (turn.chat.userId !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenException();
    }
    return this.databaseService.conversation.update({
      where: { id },
      data: {
        flagged: true,
        flaggedAt: new Date(),
        feedback: feedback?.trim().slice(0, 2000) || null,
      },
      select: { id: true, flagged: true, feedback: true, flaggedAt: true },
    });
  }

  /** Audit journal for administrators. */
  getAudit(options: { flaggedOnly?: boolean; take?: number }) {
    return this.databaseService.conversation.findMany({
      where: options.flaggedOnly ? { flagged: true } : {},
      orderBy: { createdAt: 'desc' },
      take: Math.min(options.take ?? 100, 500),
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }

  async getStats(user: AuthUser) {
    const scope = user.role === 'ADMIN' ? {} : { userId: user.id };
    const [conversations, chats, flagged, unanswered] = await Promise.all([
      this.databaseService.conversation.count({ where: scope }),
      this.databaseService.chat.count({ where: scope }),
      this.databaseService.conversation.count({
        where: { ...scope, flagged: true },
      }),
      this.databaseService.conversation.count({
        where: { ...scope, noSource: true },
      }),
    ]);
    return { conversations, chats, flagged, unanswered };
  }

  private async getOwnedChat(user: AuthUser, chatId: number) {
    const chat = await this.databaseService.chat.findUnique({
      where: { id: chatId },
    });
    if (!chat) throw new NotFoundException('Conversation introuvable.');
    if (chat.userId !== user.id) throw new ForbiddenException();
    return chat;
  }

  private isArabic(text: string) {
    const arabic = (text.match(/[؀-ۿ]/g) || []).length;
    return arabic > text.replace(/\s/g, '').length * 0.3;
  }
}
