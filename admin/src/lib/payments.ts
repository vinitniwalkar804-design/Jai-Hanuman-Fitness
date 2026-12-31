import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';

export type AdminPaymentStatus =
  | 'created'
  | 'authorized'
  | 'captured'
  | 'reconciliation_required'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

export type AdminPayment = {
  id: string;
  subscriptionId: string;
  memberId: string;
  branchId: string;
  provider: 'razorpay';
  orderId?: string;
  paymentId?: string;
  status: AdminPaymentStatus;
  amountPaise: number;
  currency: 'INR';
  receipt?: string;
  errorCode?: string;
  errorDescription?: string;
  verifiedAt?: string;
  capturedAt?: string;
  failedAt?: string;
  refundedAt?: string;
  reconciliationReason?: string;
  reconciliationAt?: string;
  reconciliationResolvedAt?: string;
  reconciliationResolution?: string;
  statusHistory?: Array<{ status: string; at: string; via?: string; reason?: string }>;
  createdAt: string;
  updatedAt: string;
};

export type PaymentPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type PaymentListResult = {
  items: AdminPayment[];
  pagination: PaymentPagination;
};

export type PaymentListParams = {
  status?: AdminPaymentStatus;
  memberId?: string;
  page?: number;
  limit?: number;
};

export type ReconciliationSubscription = {
  _id: string;
  status: string;
  planName?: string;
  member?: string;
  finalAmountPaise?: number;
  createdAt?: string;
};

export type ReconciliationReport = {
  generatedAt: string;
  bounded: boolean;
  summary: { flagged: number; driftedCaptured: number; activeWithoutCapture: number };
  flagged: AdminPayment[];
  driftedCaptured: AdminPayment[];
  activeWithoutCapture: ReconciliationSubscription[];
};

export type ReconciliationRunSummary = {
  scanned: number;
  resolved: number;
  flagged: number;
  activated: number;
  reviewed: number;
};

function queryString(params: PaymentListParams): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }

  const value = search.toString();
  return value ? `?${value}` : '';
}

export async function listPayments(params: PaymentListParams = {}): Promise<PaymentListResult> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<PaymentListResult>(`/payments${queryString(params)}`, { headers }),
  );
}

export async function getReconciliationReport(limit = 100): Promise<ReconciliationReport> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<ReconciliationReport>(`/payments/reconciliation?limit=${limit}`, { headers }),
  );
}

export async function runReconciliation(): Promise<ReconciliationRunSummary> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.post<ReconciliationRunSummary>('/payments/reconciliation/run', {}, { headers }),
  );
}
