import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CompanyModulesDto, SetModulesInput } from '@vantor/contracts';
import { api } from '@/lib/api';

/** Administrasi › Modul (ADR-037, M10 B1): the company's modules, switched on the server. */
export const companyModulesKey = ['company-modules'] as const;

export const useCompanyModules = () => useQuery({ queryKey: companyModulesKey, queryFn: () => api<CompanyModulesDto>('/company-modules') });

/** Changes apply to everyone at their next request; refresh this person's permissions right away. */
export function useSetModules() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SetModulesInput) => api<CompanyModulesDto>('/company-modules', { method: 'PUT', body }),
    onSuccess: async (data) => {
      qc.setQueryData(companyModulesKey, data);
      await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}
