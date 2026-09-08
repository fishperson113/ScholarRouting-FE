import {
  AgentSubscriber,
  HttpAgent,
  randomUUID,
} from '@ag-ui/client';

import { env } from '@/config/env';
import { getAuthToken } from '@/lib/api-client';

export type ChatbotPlan = 'basic' | 'pro';

export interface ScholarshipRecommendation {
  id: string;
  name: string;
}

export interface ChatAgentRunOptions {
  threadId: string;
  runId?: string;
  query: string;
  plan: ChatbotPlan;
  useProfile: boolean;
  signal?: AbortSignal;
  onRunStarted?: () => void;
  onToolCallStarted?: () => void;
  onTextStarted?: (messageId: string) => void;
  onTextContent?: (messageId: string, text: string) => void;
  onTextEnded?: (messageId: string) => void;
  onRecommendations?: (
    messageId: string | undefined,
    scholarships: ScholarshipRecommendation[],
  ) => void;
  onRunFinished?: () => void;
  onRunError?: (message: string) => void;
}

interface RecommendationPayload {
  messageId?: unknown;
  message_id?: unknown;
  scholarships?: unknown;
  recommendations?: unknown;
}

const CHAT_AGENT_URL = `${env.API_URL}/chat/ask`;
const RECOMMENDATION_EVENT_NAMES = new Set([
  'scholarship_recommendations',
  'scholarship-recommendations',
]);

function isRecommendation(value: unknown): value is ScholarshipRecommendation {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string' && typeof candidate.name === 'string';
}

function parseRecommendations(value: unknown): {
  messageId?: string;
  scholarships: ScholarshipRecommendation[];
} | null {
  if (!value || typeof value !== 'object') return null;

  const payload = value as RecommendationPayload;
  const rawScholarships = payload.scholarships ?? payload.recommendations;
  if (!Array.isArray(rawScholarships)) return null;

  const scholarships = rawScholarships.filter(isRecommendation);
  if (scholarships.length !== rawScholarships.length) return null;

  return {
    messageId: typeof payload.messageId === 'string'
      ? payload.messageId
      : typeof payload.message_id === 'string'
        ? payload.message_id
        : undefined,
    scholarships,
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Failed to get response from chatbot';
}

/**
 * Runs one AG-UI request. A fresh HttpAgent is intentionally created per run:
 * the backend owns conversation memory, while the FE sends only the new user
 * message required by its contract.
 */
export async function runChatAgent(options: ChatAgentRunOptions): Promise<void> {
  const token = await getAuthToken();
  if (!token) throw new Error('Unable to authenticate chat request');

  const agent = new HttpAgent({
    url: CHAT_AGENT_URL,
    threadId: options.threadId,
    initialMessages: [
      {
        id: randomUUID(),
        role: 'user',
        content: options.query,
      },
    ],
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const abortController = new AbortController();
  let protocolError: Error | null = null;
  const abortFromCaller = () => abortController.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', abortFromCaller, { once: true });

  const subscriber: AgentSubscriber = {
    onRunStartedEvent: () => options.onRunStarted?.(),
    onToolCallStartEvent: () => options.onToolCallStarted?.(),
    onTextMessageStartEvent: ({ event }) => {
      options.onTextStarted?.(event.messageId);
    },
    onTextMessageContentEvent: ({ event, textMessageBuffer }) => {
      options.onTextContent?.(event.messageId, `${textMessageBuffer}${event.delta}`);
    },
    onTextMessageEndEvent: ({ event }) => {
      options.onTextEnded?.(event.messageId);
    },
    onCustomEvent: ({ event }) => {
      if (!RECOMMENDATION_EVENT_NAMES.has(event.name)) return;

      const recommendations = parseRecommendations(event.value);
      if (recommendations) {
        options.onRecommendations?.(
          recommendations.messageId,
          recommendations.scholarships,
        );
      }
    },
    onRunFinishedEvent: () => options.onRunFinished?.(),
    onRunErrorEvent: ({ event }) => {
      protocolError = new Error(event.message);
      options.onRunError?.(event.message);
    },
    onRunFailed: ({ error }) => {
      if (!abortController.signal.aborted) options.onRunError?.(getErrorMessage(error));
    },
  };

  try {
    await agent.runAgent(
      {
        runId: options.runId ?? randomUUID(),
        abortController,
        forwardedProps: {
          plan: options.plan,
          use_profile: options.useProfile,
        },
        tools: [],
        context: [],
      },
      subscriber,
    );
    if (protocolError) throw protocolError;
  } finally {
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function createChatThreadId(): string {
  return randomUUID();
}

export function createChatRunId(): string {
  return randomUUID();
}
