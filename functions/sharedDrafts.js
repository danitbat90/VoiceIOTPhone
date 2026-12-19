import { TableSessionError } from "./tableSession.js";

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function parseAllocation(source) {
  const allocationMode = source?.allocationMode == null || source?.allocationMode === ""
    ? "ALL"
    : String(source.allocationMode);
  if (allocationMode !== "ALL" && allocationMode !== "SUBSET") {
    fail("invalid-argument", "Allocation mode must be ALL or SUBSET.");
  }
  const allocationParticipantIds = allocationMode === "ALL"
    ? []
    : [...new Set(asArray(source?.allocationParticipantIds).map((id) => String(id ?? "").trim()).filter(Boolean))].sort();
  if (allocationMode === "SUBSET" && allocationParticipantIds.length < 1) {
    fail("invalid-argument", "Choose at least one guest.");
  }
  return { allocationMode, allocationParticipantIds };
}

export function assertAllocationMembers(allocation, memberIds) {
  if (allocation.allocationMode !== "SUBSET") return;
  if (allocation.allocationParticipantIds.some((id) => !memberIds.has(id))) {
    fail("invalid-argument", "Allocation includes a guest who is not at this table.");
  }
}

export function sharedFields(line) {
  if (line?.shared !== true) return {};
  return { shared: true, ...parseAllocation(line) };
}

export function applySubmitAllocations(lines, data, memberIds) {
  const forceShared = data?.shared === true;
  const requestAllocation = forceShared && (data?.allocationMode != null || data?.allocationParticipantIds != null)
    ? parseAllocation(data)
    : null;
  return lines.map((line) => {
    const shared = forceShared || line.shared === true;
    if (!shared) return line;
    const allocation = line.shared === true
      ? parseAllocation(line)
      : (requestAllocation ?? { allocationMode: "ALL", allocationParticipantIds: [] });
    assertAllocationMembers(allocation, memberIds);
    return { ...line, shared: true, ...allocation };
  });
}

export function assertCartAllocations(lines, memberIds) {
  for (const line of lines) {
    if (line.shared !== true) continue;
    assertAllocationMembers(parseAllocation(line), memberIds);
  }
}

export function groupSubmitLines(lines) {
  const personal = [];
  const sharedBuckets = new Map();
  for (const line of lines) {
    if (line.shared !== true) {
      personal.push(line);
      continue;
    }
    const allocation = parseAllocation(line);
    const key = `${allocation.allocationMode}:${allocation.allocationParticipantIds.join(",")}`;
    if (!sharedBuckets.has(key)) {
      sharedBuckets.set(key, { shared: true, allocation, lines: [] });
    }
    sharedBuckets.get(key).lines.push(line);
  }
  const groups = [];
  if (personal.length) groups.push({ shared: false, allocation: null, lines: personal });
  groups.push(...sharedBuckets.values());
  return groups;
}
