import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgePanel } from "./KnowledgePanel";

vi.mock("./firebase", () => ({ getDb: () => ({}) }));
vi.mock("@voice-iot-waiter/firebase-data", () => ({
  subscribeRestaurantKnowledge: (_db: unknown, _id: string, onChange: (rows: unknown[]) => void) => {
    onChange([]);
    return () => undefined;
  },
  subscribeRestaurantAiConfig: (_db: unknown, _id: string, onChange: (config: unknown) => void) => {
    onChange({
      restaurantId: "restaurant-a",
      enabled: true,
      provider: "GEMINI",
      model: "gemini-3.5-flash-lite",
      temperature: 0.1,
      voiceProvider: "GEMINI",
      realtimeModel: "gemini-3.1-flash-live-preview",
      realtimeVoice: "Aoede",
      transcriptionProvider: "GEMINI",
      transcriptionModel: "gemini-3.1-flash-live-preview",
      ttsProvider: "GEMINI",
      translationProvider: "GEMINI",
      translationModel: "gemini-3.5-flash-lite",
      staffLanguage: "he",
      autoDetectLanguage: true,
      autoTranslateForStaff: true,
      knowledgeMode: "FIRESTORE",
      maxToolRounds: 4,
      updatedAt: 1,
    });
    return () => undefined;
  },
  createRestaurantKnowledgeEntry: vi.fn(),
  deleteRestaurantKnowledgeEntry: vi.fn(),
  saveRestaurantAiConfig: vi.fn(),
  requestKnowledgeVectorSync: vi.fn(),
  updateRestaurantKnowledgeEntry: vi.fn(),
}));

describe("knowledge panel localization", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows Arabic knowledge chrome and hides uninstalled adapters", async () => {
    await act(async () => {
      root.render(
        <KnowledgePanel
          restaurant={{ id: "restaurant-a", name: "Harbor", defaultLanguage: "he" } as never}
          branches={[{ id: "branch-a", name: "Main" } as never]}
          locale="ar"
        />,
      );
    });
    expect(host.textContent).toContain("إضافة معرفة");
    expect(host.textContent).toContain("ضوابط الذكاء");
    expect(host.textContent).not.toContain("Add knowledge");
    expect(host.textContent).not.toContain("AI controls");
    await act(async () => {
      [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("ضوابط الذكاء"))?.click();
    });
    expect(host.textContent).toContain("تفعيل الذكاء لهذا المطعم");
    expect(host.textContent).toContain("Gemini · مثبّت");
    expect(host.textContent).not.toContain("adapter not installed");
    expect(host.textContent).not.toContain("Enable AI for this restaurant");
  });
});
