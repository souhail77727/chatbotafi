import {
  Body,
  Controller,
  forwardRef,
  Inject,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ChatService } from './chat.service';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { MajedOrchestrator } from '../majed/orchestrator/majed.orchestrator';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    @Inject(forwardRef(() => MajedOrchestrator))
    private readonly majed: MajedOrchestrator,
  ) {}

  @Post('new')
  createNewChat(@CurrentUser() user: AuthUser) {
    return this.chatService.createNewChat(user);
  }

  /** Same contract as before; answers now go through the Majed orchestrator. */
  @Post()
  chat(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      message: string;
      chatId?: number | null;
      assistant?: string | null;
      marcheId?: number | null;
      language?: string | null;
    },
  ) {
    return this.majed.ask(user, body ?? {});
  }

  @Get('chats')
  getChats(@CurrentUser() user: AuthUser) {
    return this.chatService.getChats(user);
  }

  @Get('history/:chatId')
  getChatHistory(
    @CurrentUser() user: AuthUser,
    @Param('chatId', ParseIntPipe) chatId: number,
  ) {
    return this.chatService.getChatHistory(user, chatId);
  }

  @Get('history')
  getHistory(@CurrentUser() user: AuthUser) {
    return this.chatService.getHistory(user);
  }

  @Get('stats')
  getStats(@CurrentUser() user: AuthUser) {
    return this.chatService.getStats(user);
  }

  @Post('conversations/:id/flag')
  flag(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { feedback?: string },
  ) {
    return this.chatService.flagConversation(user, id, body?.feedback);
  }

  @Roles('ADMIN')
  @Get('audit')
  audit(@Query('flagged') flagged?: string, @Query('take') take?: string) {
    return this.chatService.getAudit({
      flaggedOnly: flagged === 'true',
      take: take ? Number(take) : undefined,
    });
  }

  @Delete(':chatId')
  deleteChat(
    @CurrentUser() user: AuthUser,
    @Param('chatId', ParseIntPipe) chatId: number,
  ) {
    return this.chatService.deleteChat(user, chatId);
  }
}
