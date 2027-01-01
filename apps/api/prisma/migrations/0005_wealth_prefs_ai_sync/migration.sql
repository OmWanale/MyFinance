-- CreateEnum
CREATE TYPE "InvestmentType" AS ENUM ('STOCK', 'MUTUAL_FUND', 'FIXED_DEPOSIT', 'GOLD', 'BOND', 'OTHER');

-- CreateEnum
CREATE TYPE "InvestmentTxType" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "LiabilityType" AS ENUM ('LOAN', 'CREDIT_CARD', 'PERSONAL_DEBT', 'EDUCATION_LOAN', 'VEHICLE_LOAN', 'OTHER');

-- CreateEnum
CREATE TYPE "InterestRateType" AS ENUM ('FIXED', 'VARIABLE');

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "client_request_id" VARCHAR(120);

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "date_format" VARCHAR(20) NOT NULL DEFAULT 'YYYY-MM-DD',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "theme" VARCHAR(16) NOT NULL DEFAULT 'system',
    "dashboard_prefs" JSONB,
    "notification_prefs" JSONB,
    "default_account_id" TEXT,
    "default_income_category_id" TEXT,
    "default_expense_category_id" TEXT,
    "tracking_start_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "InvestmentType" NOT NULL,
    "units_milli" BIGINT NOT NULL DEFAULT 0,
    "invested_amount_paise" BIGINT NOT NULL DEFAULT 0,
    "current_value_paise" BIGINT NOT NULL DEFAULT 0,
    "purchase_date" DATE NOT NULL,
    "notes" VARCHAR(500),
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_transactions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "type" "InvestmentTxType" NOT NULL,
    "units_milli" BIGINT NOT NULL DEFAULT 0,
    "amount_paise" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "account_id" TEXT,
    "transaction_id" TEXT,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_valuations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "value_paise" BIGINT NOT NULL,
    "as_of_date" DATE NOT NULL,
    "notes" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_valuations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liabilities" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "LiabilityType" NOT NULL,
    "principal_paise" BIGINT NOT NULL,
    "outstanding_paise" BIGINT NOT NULL,
    "interest_rate_bps" INTEGER NOT NULL DEFAULT 0,
    "rate_type" "InterestRateType" NOT NULL DEFAULT 'FIXED',
    "emi_paise" BIGINT,
    "due_day_of_month" INTEGER,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "notes" VARCHAR(500),
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "liabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liability_payments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "liability_id" TEXT NOT NULL,
    "amount_paise" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "account_id" TEXT,
    "transaction_id" TEXT,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "liability_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "content" TEXT NOT NULL,
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "facts_snapshot" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_user_id_key" ON "user_preferences"("user_id");

-- CreateIndex
CREATE INDEX "investments_user_id_is_archived_idx" ON "investments"("user_id", "is_archived");

-- CreateIndex
CREATE INDEX "investment_transactions_user_id_investment_id_date_idx" ON "investment_transactions"("user_id", "investment_id", "date");

-- CreateIndex
CREATE INDEX "investment_valuations_user_id_investment_id_as_of_date_idx" ON "investment_valuations"("user_id", "investment_id", "as_of_date");

-- CreateIndex
CREATE INDEX "liabilities_user_id_is_archived_idx" ON "liabilities"("user_id", "is_archived");

-- CreateIndex
CREATE INDEX "liability_payments_user_id_liability_id_date_idx" ON "liability_payments"("user_id", "liability_id", "date");

-- CreateIndex
CREATE INDEX "ai_conversations_user_id_updated_at_idx" ON "ai_conversations"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "ai_messages_conversation_id_created_at_idx" ON "ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_client_request_id_key" ON "transactions"("client_request_id");

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_valuations" ADD CONSTRAINT "investment_valuations_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liabilities" ADD CONSTRAINT "liabilities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liability_payments" ADD CONSTRAINT "liability_payments_liability_id_fkey" FOREIGN KEY ("liability_id") REFERENCES "liabilities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

