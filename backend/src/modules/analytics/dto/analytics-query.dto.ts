import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ANALYTICS_BASES = ['compra', 'fatura'] as const;
export type AnalyticsBasis = (typeof ANALYTICS_BASES)[number];

export const ANALYSIS_GROUP_TYPES = ['ITEM', 'LOJA'] as const;
export type AnalysisGroupType = (typeof ANALYSIS_GROUP_TYPES)[number];

const toStringArray = ({ value }: { value: unknown }) => {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    return trimmed
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
};

export class AnalyticsQueryDto {
  @IsOptional()
  @IsInt({ message: 'O ano deve ser um número inteiro.' })
  @Min(2000)
  @Max(2100)
  year?: number;

  // fatura (padrão, usado pelo Dashboard) = mês de vencimento de cada parcela; compra = mês da data da compra
  @IsOptional()
  @IsIn(ANALYTICS_BASES, { message: "A visão deve ser 'compra' ou 'fatura'." })
  basis?: AnalyticsBasis;
}

export class ItemSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsInt({ message: 'O ano deve ser um número inteiro.' })
  @Min(2000)
  @Max(2100)
  year?: number;

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  items?: string[];

  @IsOptional()
  @IsUUID()
  groupId?: string;
}

export class ListAnalysisGroupsQueryDto {
  @IsOptional()
  @IsIn(ANALYSIS_GROUP_TYPES)
  tipo?: AnalysisGroupType;
}

export class CreateAnalysisGroupDto {
  @IsIn(ANALYSIS_GROUP_TYPES)
  tipo: AnalysisGroupType;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do grupo.' })
  @MaxLength(80)
  nome: string;

  @Transform(({ value }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => String(v).trim()).filter(Boolean))]
      : [],
  )
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1, { message: 'Selecione pelo menos 1 item ou loja para o grupo.' })
  @ArrayMaxSize(100)
  itens: string[];
}

export class UpdateAnalysisGroupDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do grupo.' })
  @MaxLength(80)
  nome?: string;

  @Transform(({ value }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => String(v).trim()).filter(Boolean))]
      : undefined,
  )
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1, { message: 'Selecione pelo menos 1 item ou loja para o grupo.' })
  @ArrayMaxSize(100)
  itens?: string[];
}
