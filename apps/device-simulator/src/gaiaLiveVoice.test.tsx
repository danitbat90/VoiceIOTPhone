import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GaiaLiveVoice } from "./GaiaLiveVoice";

describe("GAIA live voice stage", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
  });

  async function renderVoice(
    language: string,
    onStart = vi.fn(),
    props: { visual?: "idle" | "speaking"; dishPreview?: { menuItemId: string; name: string; imageUrl: string } | null } = {},
  ) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <GaiaLiveVoice
          language={language}
          visual={props.visual ?? "idle"}
          dishPreview={props.dishPreview ?? null}
          canStart
          onStart={onStart}
          onStop={vi.fn()}
        />,
      );
    });
    return onStart;
  }

  it("shows the curved English voice stage without demo dish photos", async () => {
    const onStart = await renderVoice("en");
    expect(host?.textContent).toContain("How may I help you?");
    expect(host?.textContent).toContain("Touch to begin");
    expect(host?.textContent).toContain("A new dining experience");
    expect(host?.querySelector(".gaia-live-halo")).toBeTruthy();
    expect(host?.querySelector(".gaia-liquid")).toBeTruthy();
    expect(host?.querySelector("img")).toBeNull();
    await act(async () => { host?.querySelector("button")?.click(); });
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("renders Hebrew captions on a curved arc", async () => {
    await renderVoice("he");
    expect(host?.textContent).toContain("איך אפשר לעזור?");
    expect(host?.querySelector(".gaia-caption-arc")).toBeTruthy();
    expect(host?.querySelector(".gaia-live-copy-plain")).toBeNull();
  });

  it("renders French captions when Live language is French", async () => {
    await renderVoice("fr");
    expect(host?.textContent).toContain("Comment puis-je vous aider");
    expect(host?.textContent).toContain("Touchez pour commencer");
    expect(host?.querySelector(".gaia-live-screen")?.getAttribute("data-language")).toBe("fr");
  });

  it("shows paced spoken transcript on curved arcs while speaking", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <GaiaLiveVoice
          language="en"
          spokenCaption="Bonjour et bienvenue"
          visual="speaking"
          dishPreview={null}
          canStart
          onStart={vi.fn()}
          onStop={vi.fn()}
        />,
      );
    });
    expect(host?.querySelector(".gaia-caption-arc")).toBeTruthy();
    expect(host?.querySelector(".gaia-karaoke")).toBeNull();
    expect(host?.textContent).toMatch(/Bonjour|bienvenue/i);
    expect(host?.textContent).not.toContain("GAIA is speaking");
  });

  it("loads a dish photo into the live voice ring", async () => {
    await renderVoice("en", vi.fn(), {
      visual: "speaking",
      dishPreview: {
        menuItemId: "demo-item-steak",
        name: "Steak",
        imageUrl: "https://cdn.example.com/steak.jpg",
      },
    });
    const image = host?.querySelector("img") as HTMLImageElement | null;
    expect(image?.getAttribute("src")).toBe("https://cdn.example.com/steak.jpg");
    expect(image?.getAttribute("alt")).toBe("Steak");
    await act(async () => { image?.dispatchEvent(new Event("load")); });
    expect(host?.querySelector(".gaia-live-screen")?.getAttribute("data-item-ready")).toBe("true");
  });
});
