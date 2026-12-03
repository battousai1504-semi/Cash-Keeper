import type {Budget, Entry} from './types';

/** 0 below 80% of the limit, 1 from 80%, 2 from 100%. */
export const budgetLevel = (spent: number, limit: number): 0 | 1 | 2 => limit <= 0 ? 0 : spent >= limit ? 2 : spent >= limit * 0.8 ? 1 : 0;

/** The budget in force for a month: the latest one set on or before it. */
export function budgetInForce(budgets: Budget[], month: string, categoryId = ''): Budget | undefined {
  return budgets.filter(budget => budget.categoryId === categoryId && budget.month <= month)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
}

/** Spending against the monthly budget and every category limit for one month. */
export function monthBudgetStatus(entries: Entry[], budgets: Budget[], month: string) {
  const expenses = entries.filter(entry => entry.type === 'expense' && entry.date.startsWith(month));
  const spent = expenses.reduce((sum, entry) => sum + entry.amount, 0);
  const limit = budgetInForce(budgets, month)?.amount ?? 0;
  const categoryIds = new Set(budgets.filter(budget => budget.categoryId).map(budget => budget.categoryId));
  const categories = [...categoryIds].map(categoryId => {
    const categoryLimit = budgetInForce(budgets, month, categoryId)?.amount ?? 0;
    const categorySpent = expenses.filter(entry => entry.categoryId === categoryId).reduce((sum, entry) => sum + entry.amount, 0);
    return {categoryId, spent: categorySpent, limit: categoryLimit, level: budgetLevel(categorySpent, categoryLimit)};
  }).filter(item => item.limit > 0);
  return {spent, limit, level: budgetLevel(spent, limit), categories};
}
