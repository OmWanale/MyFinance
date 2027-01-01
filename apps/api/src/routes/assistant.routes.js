import { Router } from "express";
import { z } from "zod";
import { formatPaiseToInr } from "@my-finance/shared";
import { generateAiExplanation, getAiProviderStatus } from "../lib/ai-provider.js";
import { prisma } from "../lib/prisma.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireCsrfToken } from "../middleware/csrf.js";
import { createAiRateLimiter } from "../middleware/rate-limit.js";
import { validateBody } from "../middleware/validate.js";
import { createBudgetService } from "../services/budget.service.js";
import { createDashboardService } from "../services/dashboard.service.js";
import { createRecurringService } from "../services/recurring.service.js";
import { createSavingsService } from "../services/savings.service.js";
import { computeNetWorthForUser } from "./wealth.routes.js";

const askSchema = z.object({
  conversationId: z.string().trim().min(1).optional(),
  question: z.string().trim().min(2).max(500)
});

function buildDeterministicAnswer(question, facts) {
  const q = question.toLowerCase();
  if (q.includes("net worth") || q.includes("asset") || q.includes("debt") || q.includes("liabilit")) {
    return `Verified calculation from PostgreSQL:\n• Total Assets: ${formatPaiseToInr(facts.netWorth.totalAssetsPaise)} (Cash/Bank ${formatPaiseToInr(facts.netWorth.cashAndBankAssetsPaise)} + Investments ${formatPaiseToInr(facts.netWorth.investmentValuePaise)})\n• Total Liabilities: ${formatPaiseToInr(facts.netWorth.totalLiabilitiesPaise)}\n• Net Worth: ${formatPaiseToInr(facts.netWorth.netWorthPaise)}`;
  }
  if (q.includes("budget")) {
    const alerts = facts.budgets.filter((b) => b.status !== "ON_TRACK");
    if (facts.budgets.length === 0) return "You currently have no active budgets configured.";
    return `Active budgets (${facts.budgets.length}): ${alerts.length} need attention.\n` +
      facts.budgets.map((b) => `• ${b.name}: ${formatPaiseToInr(b.spentPaise)} / ${formatPaiseToInr(b.amountPaise)} (${b.percentageSpentDisplay}, ${b.status})`).join("\n");
  }
  if (q.includes("goal") || q.includes("saving")) {
    if (facts.goals.length === 0) return "You have no savings goals yet.";
    return facts.goals.map((g) => `• ${g.name}: ${formatPaiseToInr(g.savedAmountPaise)} / ${formatPaiseToInr(g.targetAmountPaise)} (${g.percentageDisplay})`).join("\n");
  }
  if (q.includes("recurring") || q.includes("upcoming") || q.includes("bill")) {
    if (facts.upcomingRecurring.length === 0) return "You have no active recurring schedules.";
    return facts.upcomingRecurring.map((r) => `• ${r.name}: ${formatPaiseToInr(r.amountPaise)} (${r.frequency}, next: ${r.nextOccurrenceDate})`).join("\n");
  }
  if (q.includes("top") || q.includes("most") || q.includes("where")) {
    if (facts.topCategories.length === 0) return "No expenses recorded for the current month yet.";
    return "Top expense categories this month:\n" +
      facts.topCategories.map((c) => `• ${c.name}: ${formatPaiseToInr(c.amountPaise)} (${c.percentageDisplay})`).join("\n");
  }
  return `Verified summary for this month (${facts.range.startDate} to ${facts.range.endDate}):\n• Live Active Balance: ${formatPaiseToInr(facts.summary.totalBalancePaise)}\n• Income: ${formatPaiseToInr(facts.summary.totalIncomePaise)}\n• Expenses: ${formatPaiseToInr(facts.summary.totalExpensePaise)}\n• Net Savings: ${formatPaiseToInr(facts.summary.netSavingsPaise)} (${facts.summary.savingsRateDisplay})\n• Net Worth: ${formatPaiseToInr(facts.netWorth.netWorthPaise)}`;
}

export function createAssistantRouter({ authRepo, financeRepos, prismaClient = prisma, rateLimitConfig }) {
  const router = Router();
  const dashboardService = createDashboardService(financeRepos);
  const budgetService = createBudgetService(financeRepos);
  const savingsService = createSavingsService(financeRepos);
  const recurringService = createRecurringService(financeRepos);
  const aiLimiter = createAiRateLimiter(rateLimitConfig);

  router.use(createRequireAuth(authRepo));

  router.get("/status", (_req, res) => {
    res.json({
      success: true,
      data: getAiProviderStatus(),
      timestamp: new Date().toISOString()
    });
  });

  router.get("/conversations", async (req, res, next) => {
    try {
      const items = await prismaClient.aiConversation.findMany({
        where: { userId: req.user.id },
        include: { messages: { orderBy: [{ createdAt: "asc" }] } },
        orderBy: [{ updatedAt: "desc" }],
        take: 20
      });
      res.json({ success: true, data: { items }, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/ask", aiLimiter, requireCsrfToken, validateBody(askSchema), async (req, res, next) => {
    try {
      const { question, conversationId } = req.validatedBody;
      const userId = req.user.id;

      // Always pull verified facts strictly from authenticated backend services.
      const [dashboard, budgetsData, savingsData, recurringData, netWorth] = await Promise.all([
        dashboardService.getOverview(userId, { preset: "this_month" }),
        budgetService.listBudgets(userId, { includeArchived: false }),
        savingsService.listGoals(userId, { includeArchived: false }),
        recurringService.listSchedules(userId),
        computeNetWorthForUser(prismaClient, userId)
      ]);

      const facts = {
        range: dashboard.range,
        formattedInrSummary: {
          totalBalance: formatPaiseToInr(dashboard.summary.totalBalancePaise),
          totalIncome: formatPaiseToInr(dashboard.summary.totalIncomePaise),
          totalExpenses: formatPaiseToInr(dashboard.summary.totalExpensePaise),
          netSavings: formatPaiseToInr(dashboard.summary.netSavingsPaise),
          savingsRate: dashboard.summary.savingsRateDisplay,
          totalAssets: formatPaiseToInr(netWorth.totalAssetsPaise),
          cashAndBankAssets: formatPaiseToInr(netWorth.cashAndBankAssetsPaise),
          investmentValue: formatPaiseToInr(netWorth.investmentValuePaise),
          totalLiabilities: formatPaiseToInr(netWorth.totalLiabilitiesPaise),
          netWorth: formatPaiseToInr(netWorth.netWorthPaise)
        },
        summary: dashboard.summary,
        topCategories: dashboard.expenseBreakdown.slice(0, 5),
        budgets: budgetsData.items,
        goals: savingsData.items,
        upcomingRecurring: recurringData.items.filter((i) => i.status === "ACTIVE").slice(0, 5),
        netWorth
      };

      let aiResult = { isAiGenerated: false, provider: null, text: null };
      let aiError = null;
      const statusBeforeAsk = getAiProviderStatus();
      try {
        aiResult = await generateAiExplanation({
          systemPrompt:
            "You are a concise personal finance assistant for My Finance (INR currency). Use ONLY the verified JSON facts supplied. Always prefer the pre-formatted INR strings in formattedInrSummary. Note that all *Paise fields are integer paise where 100 paise = ₹1.00 — never report paise as rupees. Never invent numbers or suggest executing transactions automatically.",
          userQuestion: question,
          facts
        });
      } catch (err) {
        aiResult = { isAiGenerated: false, provider: null, text: null };
        if (statusBeforeAsk.configured) {
          const isTimeout =
            err?.name === "TimeoutError" || err?.name === "AbortError";
          const httpStatus = err?.status ? ` (HTTP ${err.status})` : "";
          aiError = isTimeout
            ? `The AI provider (${statusBeforeAsk.provider}) timed out. Showing verified calculations from PostgreSQL instead.`
            : `The AI provider (${statusBeforeAsk.provider}) could not generate a response${httpStatus}. Showing verified calculations from PostgreSQL instead.`;
        }
      }

      const answerText = aiResult.text || buildDeterministicAnswer(question, facts);

      let conv = conversationId
        ? await prismaClient.aiConversation.findFirst({ where: { id: conversationId, userId } })
        : null;
      if (!conv) {
        conv = await prismaClient.aiConversation.create({
          data: { userId, title: question.slice(0, 80) }
        });
      }

      await prismaClient.aiMessage.create({
        data: { conversationId: conv.id, role: "user", content: question, isAiGenerated: false }
      });
      const assistantMsg = await prismaClient.aiMessage.create({
        data: {
          conversationId: conv.id,
          role: "assistant",
          content: answerText,
          isAiGenerated: aiResult.isAiGenerated,
          factsSnapshot: facts
        }
      });

      res.json({
        success: true,
        data: {
          conversationId: conv.id,
          message: assistantMsg,
          aiProvider: getAiProviderStatus(),
          ...(aiError ? { aiError } : {}),
          facts
        },
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
