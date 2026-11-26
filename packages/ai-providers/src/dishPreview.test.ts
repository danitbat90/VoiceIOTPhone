import { describe, expect, it } from "vitest";
import { dishPreviewDecisionFromVoiceTool, dishPreviewFromVoiceTool } from "./dishPreview";

describe("dishPreviewDecisionFromVoiceTool", () => {
  it("shows get_menu_item imageUrl when present", () => {
    expect(dishPreviewDecisionFromVoiceTool("get_menu_item", {
      found: true,
      item: {
        menuItemId: "demo-item-steak",
        name: "Steak",
        imageUrl: "https://cdn.example.com/steak.jpg",
      },
    })).toEqual({
      action: "show",
      preview: {
        menuItemId: "demo-item-steak",
        name: "Steak",
        imageUrl: "https://cdn.example.com/steak.jpg",
      },
    });
  });

  it("uses only the top search result photo, never a later dish", () => {
    expect(dishPreviewDecisionFromVoiceTool("search_menu", {
      results: [
        { menuItemId: "burger", name: "Hamburger", imageUrl: "" },
        { menuItemId: "steak", name: "Steak", imageUrl: "https://cdn.example.com/steak.jpg" },
      ],
    })).toEqual({ action: "clear" });
  });

  it("shows the top search result when it has a photo", () => {
    expect(dishPreviewFromVoiceTool("search_menu", {
      results: [
        { menuItemId: "steak", name: "Steak", imageUrl: "https://cdn.example.com/steak.jpg" },
        { menuItemId: "burger", name: "Hamburger", imageUrl: "" },
      ],
    })?.menuItemId).toBe("steak");
  });

  it("clears when the looked-up dish has no photo", () => {
    expect(dishPreviewDecisionFromVoiceTool("get_menu_item", {
      found: true,
      item: { menuItemId: "burger", name: "Hamburger", imageUrl: "" },
    })).toEqual({ action: "clear" });
  });

  it("shows the top detailed result photo from search_menu_with_details", () => {
    expect(dishPreviewDecisionFromVoiceTool("search_menu_with_details", {
      results: [{ menuItemId: "steak", name: "Steak", imageUrl: "" }],
      details: [{
        menuItemId: "steak",
        name: "Steak",
        imageUrl: "https://cdn.example.com/steak.jpg",
      }],
    })).toEqual({
      action: "show",
      preview: {
        menuItemId: "steak",
        name: "Steak",
        imageUrl: "https://cdn.example.com/steak.jpg",
      },
    });
  });

  it("ignores non-menu tools", () => {
    expect(dishPreviewDecisionFromVoiceTool("get_order_draft", { order: null })).toEqual({ action: "ignore" });
  });
});
