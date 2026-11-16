'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AskInput, AssistantConversationDto, AssistantConversationSummary, AssistantMessageDto, AssistantQuotaDto, AssistantStreamEvent, ProblemDetails } from '@vantor/contracts';
import { api, ApiError } from '@/lib/api';

export const useAssistantQuota = (enabled = true) => useQuery({ queryKey: ['assistant', 'quota'], queryFn: () => api<AssistantQuotaDto>('/assistant/quota'), enabled, staleTime: 30_000 });

export const useConversations = () => useQuery({ queryKey: ['assistant', 'conversations'], queryFn: () => api<AssistantConversationSummary[]>('/assistant/conversations') });

export const useConversation = (id: string | null) =>
  useQuery({ queryKey: ['assistant', 'conversation', id], queryFn: () => api<AssistantConversationDto>(`/assistant/conversations/${id}`), enabled: !!id });

export function useFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, value }: { id: string; value: 'up' | 'down' | null }) => api<AssistantMessageDto>(`/assistant/messages/${id}/feedback`, { method: 'POST', body: { value } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['assistant', 'conversation'] }),
  });
}

function csrf(): string | undefined {
  const c = document.cookie.split('; ').find((x) => x.startsWith('csrf='));
  return c ? decodeURIComponent(c.slice(5)) : undefined;
}

/**
 * POST /assistant/ask and read its Server-Sent Events as they arrive (`conversation`, `step`…,
 * then `answer` or `error`). Errors before the stream starts come back as an ApiError.
 */
export async function askStream(body: AskInput, onEvent: (e: AssistantStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  const headers: Record<string, string> = { Accept: 'text/event-stream', 'Content-Type': 'application/json' };
  const token = csrf();
  if (token) headers['x-csrf-token'] = token;
  const res = await fetch('/api/v1/assistant/ask', { method: 'POST', headers, credentials: 'same-origin', body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) {
    const data: unknown = await res.json().catch(() => null);
    const problem = data && typeof data === 'object' && 'code' in data ? (data as ProblemDetails) : { type: 'about:blank', title: 'Error', status: res.status, code: `HTTP_${res.status}` };
    throw new ApiError(res.status, problem);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut: number;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const line = block.split('\n').find((l) => l.startsWith('data: '));
      if (line) onEvent(JSON.parse(line.slice(6)) as AssistantStreamEvent);
    }
  }
}
