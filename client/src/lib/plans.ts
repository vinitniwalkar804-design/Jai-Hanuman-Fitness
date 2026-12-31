import { apiClient } from './apiClient';

export interface PublicPlanBranch {
  id: string;
  name: string;
  slug: string;
  city: string;
}

export interface PublicPlan {
  id: string;
  name: string;
  slug: string;
  description: string;
  durationDays: number;
  pricePaise: number;
  currency: 'INR';
  features: string[];
  allBranches: boolean;
  branches: PublicPlanBranch[];
  displayOrder: number;
}

export interface PublicPlanList {
  items: PublicPlan[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const plansApi = {
  list() {
    return apiClient.get<PublicPlanList>('/plans?limit=100');
  },
};
