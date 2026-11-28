import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const ANALYTICS_BASES = ['compra', 'fatura'] as const;
export type AnalyticsBasis = (typeof ANALYTICS_BASES)[number];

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
}
