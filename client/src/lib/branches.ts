import { apiClient } from './apiClient';

export interface PublicBranch {
  id: string;
  name: string;
  slug: string;
  city: string;
  state: string;
  phone?: string | null;
}

export const branchesApi = {
  list() {
    return apiClient.get<{ items: PublicBranch[] }>('/branches?limit=100');
  },
};
