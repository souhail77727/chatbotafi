import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
} from '@nestjs/common';
import {
  ARTICLE_50_RULES,
  ARTICLE_50_SOURCE,
  checkArticle50,
  Nature,
} from './procedure-simplifiee';

const NATURES: Nature[] = ['TRAVAUX', 'FOURNITURES', 'SERVICES', 'ETUDES'];

@Controller('tools')
export class ToolsController {
  @Get('procedure-simplifiee/rules')
  rules() {
    return {
      rules: Object.values(ARTICLE_50_RULES),
      source: ARTICLE_50_SOURCE,
    };
  }

  @Post('procedure-simplifiee')
  check(
    @Body()
    body: {
      nature?: string;
      secteurTic?: boolean;
      montantTTC?: number | string;
    },
  ) {
    const nature = String(body?.nature || '').toUpperCase() as Nature;
    if (!NATURES.includes(nature)) {
      throw new BadRequestException(
        'Nature de la commande invalide (TRAVAUX, FOURNITURES, SERVICES, ETUDES).',
      );
    }
    const montantTTC = Number(
      String(body?.montantTTC ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    );
    if (!Number.isFinite(montantTTC) || montantTTC <= 0) {
      throw new BadRequestException('Montant estimé TTC invalide.');
    }
    return checkArticle50({
      nature,
      secteurTic: !!body?.secteurTic,
      montantTTC,
    });
  }
}
