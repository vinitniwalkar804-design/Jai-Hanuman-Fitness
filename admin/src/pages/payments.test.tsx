import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getReconciliationReport, listPayments, runReconciliation } from '../lib/payments';
import type { AdminPayment, ReconciliationReport } from '../lib/payments';
import PaymentsPage from './PaymentsPage';

vi.mock('../lib/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/payments')>();
  return {
    ...actual,
    listPayments: vi.fn(),
    getReconciliationReport: vi.fn(),
    runReconciliation: vi.fn(),
  };
});

const flaggedPayment: AdminPayment = {
  id: 'payment-1',
  subscriptionId: 'subscription-1',
  memberId: 'member-1',
  branchId: 'branch-1',
  provider: 'razorpay',
  orderId: 'order_1',
  paymentId: 'pay_1',
  status: 'reconciliation_required',
  amountPaise: 150_000,
  currency: 'INR',
  reconciliationReason: 'SUBSCRIPTION_CANCELLED',
  reconciliationAt: '2026-10-05T00:00:00.000Z',
  createdAt: '2026-10-05T00:00:00.000Z',
  updatedAt: '2026-10-05T00:00:00.000Z',
};

const report: ReconciliationReport = {
  generatedAt: '2026-10-05T00:00:00.000Z',
  bounded: true,
  summary: { flagged: 1, driftedCaptured: 0, activeWithoutCapture: 0 },
  flagged: [flaggedPayment],
  driftedCaptured: [],
  activeWithoutCapture: [],
};

function renderPage(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('payments admin page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listPayments).mockResolvedValue({
      items: [flaggedPayment],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.mocked(getReconciliationReport).mockResolvedValue(report);
    vi.mocked(runReconciliation).mockResolvedValue({
      scanned: 1,
      resolved: 1,
      flagged: 0,
      activated: 0,
      reviewed: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows payments and the reconciliation summary', async () => {
    renderPage(<PaymentsPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Payments' })).toBeInTheDocument();
    expect(await screen.findByText('order_1')).toBeInTheDocument();
    expect(screen.getByText('Reconciliation required', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.getByText('SUBSCRIPTION_CANCELLED')).toBeInTheDocument();
  });

  it('runs reconciliation after confirmation and reports the summary', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage(<PaymentsPage />);
    await screen.findByText('order_1');

    await user.click(screen.getByRole('button', { name: 'Run reconciliation' }));

    await waitFor(() => expect(runReconciliation).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/1 resolved/)).toBeInTheDocument();
  });
});
