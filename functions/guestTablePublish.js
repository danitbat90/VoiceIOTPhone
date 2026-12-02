/** Best-effort refresh of the guest table snapshot. Failures must not undo the mutation that triggered it. */
export async function touchGuestTableView(db, sessionId) {
  const id = String(sessionId ?? "").trim();
  if (!id) return;
  try {
    const { publishGuestTableView } = await import("./guestTableView.js");
    await publishGuestTableView(db, id);
  } catch {
    // The next table read rebuilds the same view from the session documents.
  }
}
