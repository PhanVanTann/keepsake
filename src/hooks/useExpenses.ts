import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { expenseRepo } from '@/data';

// Danh mục gần như tĩnh (tạo mới đã tự invalidate ở useCreateCategory) — khỏi cần refetch lại
// mỗi khi quay lại màn trong vòng vài phút.
export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: expenseRepo.getCategories, staleTime: 5 * 60_000 });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, icon }: { name: string; icon: string }) => expenseRepo.createCategory(name, icon),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
  });
}

export function useCurrentCycle(enabled = true) {
  return useQuery({
    queryKey: ['currentCycle'],
    queryFn: async () => (await expenseRepo.getCurrentCycle()) ?? null,
    enabled,
  });
}

// Mới nhất trước — màn "Lịch sử" liệt kê các chu kỳ đã qua, gần như tĩnh nên khỏi cần refetch
// mỗi lần quay lại màn.
export function useCycles() {
  return useQuery({ queryKey: ['cycles'], queryFn: expenseRepo.getCycles, staleTime: 60_000 });
}

export function useCycle(cycleId?: string) {
  return useQuery({
    queryKey: ['cycle', cycleId],
    queryFn: async () => (await expenseRepo.getCycle(cycleId as string)) ?? null,
    enabled: !!cycleId,
  });
}

export function useSavingGoal(cycleId?: string) {
  return useQuery({
    queryKey: ['savingGoal', cycleId],
    queryFn: async () => (await expenseRepo.getSavingGoal(cycleId as string)) ?? null,
    enabled: !!cycleId,
  });
}

export function useTransactions(cycleId?: string) {
  return useQuery({
    queryKey: ['transactions', cycleId],
    queryFn: () => expenseRepo.getTransactions(cycleId as string),
    enabled: !!cycleId,
  });
}

export function useTransaction(id: string) {
  return useQuery({
    queryKey: ['transaction', id],
    queryFn: async () => (await expenseRepo.getTransaction(id)) ?? null,
    enabled: !!id,
  });
}

// Cùng lý do với useCategories — thay đổi (tạo mới) đã tự invalidate riêng.
export function useRecurringTransactions() {
  return useQuery({
    queryKey: ['recurringTransactions'],
    queryFn: expenseRepo.getRecurringTransactions,
    staleTime: 5 * 60_000,
  });
}

export function useCreateRecurringTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof expenseRepo.createRecurringTransaction>[0]) =>
      expenseRepo.createRecurringTransaction(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recurringTransactions'] });
    },
  });
}

export function useUpdateRecurringTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & Parameters<typeof expenseRepo.updateRecurringTransaction>[1]) =>
      expenseRepo.updateRecurringTransaction(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recurringTransactions'] });
    },
  });
}

export function useDeleteRecurringTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => expenseRepo.deleteRecurringTransaction(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recurringTransactions'] });
    },
  });
}

export function useCategoryUsageCounts() {
  return useQuery({ queryKey: ['categoryUsageCounts'], queryFn: expenseRepo.getCategoryUsageCounts });
}
