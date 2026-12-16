// The phone side (android/.../CrewTrackerPlugin.java): the saved session and the trip's position tracking. In a
// browser (development, tests) a stand-in keeps the session in localStorage and tracking is only pretended.
import { registerPlugin, WebPlugin } from "@capacitor/core";

export type SavedSession = { base: string | null; token: string | null; lang: string | null };
export type TrackerStatus = {
  runId: number | null; pending: number; fixAt: number; lat: number | null; lon: number | null; accuracy: number | null;
  sentAt: number; error: string | null; permission: string;
};

export interface CrewTrackerPlugin {
  getSession(): Promise<SavedSession>;
  setSession(options: Partial<SavedSession>): Promise<void>;
  start(options: { runId: number; title: string; text: string; channel: string }): Promise<{ started: boolean; reason?: string }>;
  stop(): Promise<void>;
  flush(): Promise<void>;
  status(): Promise<TrackerStatus>;
  openSettings(): Promise<void>;
}

class WebTracker extends WebPlugin implements CrewTrackerPlugin {
  private run: number | null = null;
  async getSession(): Promise<SavedSession> {
    return { base: localStorage.getItem("crew-base"), token: localStorage.getItem("crew-token"), lang: localStorage.getItem("crew-lang") };
  }
  async setSession(options: Partial<SavedSession>) {
    for (const [key, value] of Object.entries(options)) {
      if (value) localStorage.setItem(`crew-${key}`, value);
      else localStorage.removeItem(`crew-${key}`);
    }
  }
  async start(options: { runId: number }) {
    this.run = options.runId;
    return { started: true };
  }
  async stop() {
    this.run = null;
  }
  async flush() {}
  async status(): Promise<TrackerStatus> {
    return { runId: this.run, pending: 0, fixAt: 0, lat: null, lon: null, accuracy: null, sentAt: 0, error: null, permission: "granted" };
  }
  async openSettings() {}
}

export const CrewTracker = registerPlugin<CrewTrackerPlugin>("CrewTracker", { web: () => new WebTracker() });
