-- CreateEnum
CREATE TYPE "TipoGrupoAnalise" AS ENUM ('ITEM', 'LOJA');

-- CreateTable
CREATE TABLE "grupos_analise" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tipo" "TipoGrupoAnalise" NOT NULL,
    "nome" TEXT NOT NULL,
    "itens" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grupos_analise_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grupos_analise_userId_tipo_idx" ON "grupos_analise"("userId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "grupos_analise_userId_tipo_nome_key" ON "grupos_analise"("userId", "tipo", "nome");

