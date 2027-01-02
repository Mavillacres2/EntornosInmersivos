import { ANALYSIS_CONFIG } from "../analysis/config/AnalysisConfig";

export interface SessionListItem {
  sessionId: string;
  participantCode: string;
  startedAt: string;
  finishedAt: string | null;
  status: "active" | "finished";
  scenariosCompleted: string[];
  sampleCount: number | null;
}

export interface SessionListResponse {
  items: SessionListItem[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface SessionDetail extends SessionListItem {
  cameraConfiguration?: Record<string, boolean>;
  activityResults: Array<{
    attemptId?: string;
    scenarioId: string;
    activityId: string;
    completedAt: string;
    result: Record<string, unknown>;
  }>;
  summary: Record<string, unknown> | null;
}

export interface TimelineSample {
  activityId?: string | null;
  condition?: string | null;
  analysisPerformance?: {faceFps?:number; shoulderFps?:number; handFps?:number};
  attemptId?:string;
  activityState?:string|null;
  elapsedMs: number;
  scenarioId: string | null;
  blockNumber: number | null;
  upperCamera?: {
    head?: { movementMagnitude?: number | null; orientationDeviation?: number | null };
    trunk?: { movementMagnitude?: number | null };
  };
  fullBodyCamera?: { globalMotorActivity?: number | null };
}

export interface TimelineEvent {
  activityId?: string | null;
  condition?: string | null;
  attemptId?: string;
  activityState?: string | null;
  elapsedMs: number;
  type: string;
  scenarioId: string | null;
  blockNumber: number | null;
  details?: Record<string, unknown>;
}

export interface TimelineResponse {
  peaks?: Array<{attempt:string; signal:string; value:number; times:number[]}>;
  originalCount?: number;
  handsByAttempt?: Array<{scenarioId:string; attemptId:string; total:number; checked:number;
    left:number; right:number; both:number; leftSpeed:number; rightSpeed:number}>;
  trialCoverage?: Array<{scenarioId:string; activityId:string; attemptId:string; linked:number[]; withHead:number[]}>;
  samples: TimelineSample[];
  events: TimelineEvent[];
}

export class SpecialistDataApi {
  async review(indicadores: Array<{tema: string; cantidad: number; total: number}>): Promise<string> {
    const response = await fetch(`${ANALYSIS_CONFIG.apiBaseUrl}/review`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indicadores }), signal: AbortSignal.timeout(50000)
    });
    if (!response.ok) throw new Error();
    return (await response.json()).tema;
  }

  async listSessions(filters: Record<string, string | number | undefined>): Promise<SessionListResponse> {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== "") query.set(key, String(value));
    });
    return this.request<SessionListResponse>(`/sessions?${query}`);
  }

  async getSession(sessionId: string): Promise<SessionDetail> {
    const response = await this.request<{ session: SessionDetail }>(`/sessions/${sessionId}`);
    return response.session;
  }

  async getTimeline(sessionId: string): Promise<TimelineResponse> {
    return this.request<TimelineResponse>(`/sessions/${sessionId}/timeline?maxPoints=600`);
  }

  private async request<T>(path: string): Promise<T> {
    const response = await fetch(`${ANALYSIS_CONFIG.apiBaseUrl}${path}`,{credentials:'include',cache:'no-store'});
    const payload = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "No se pudo consultar el servidor");
    return payload as T;
  }
}
