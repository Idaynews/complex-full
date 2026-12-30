export type WorkspaceExportEntity =
  | 'stays'
  | 'guests'
  | 'orders'
  | 'stocks'
  | 'staff'
  | 'reservations'
  | 'invoices'
  | 'audit-logs';

export interface AuthorizedExportParams {
  search?: string;
  status?: string;
  from?: string;
  to?: string;
}

export async function downloadAuthorizedCsv(
  entity: WorkspaceExportEntity,
  params: AuthorizedExportParams = {},
): Promise<{ filename: string; rowCount: number }> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status?.trim() && params.status !== 'ALL') qs.set('status', params.status.trim());
  if (params.from?.trim()) qs.set('from', params.from.trim());
  if (params.to?.trim()) qs.set('to', params.to.trim());

  const query = qs.toString();
  const url = `/api/restaurant/exports/${encodeURIComponent(entity)}${query ? `?${query}` : ''}`;

  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    let message = 'Export CSV refusé ou indisponible.';
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) message = payload.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || `complex2-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
  const rowCount = Number(response.headers.get('X-Export-Row-Count') || 0);

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return { filename, rowCount };
}
