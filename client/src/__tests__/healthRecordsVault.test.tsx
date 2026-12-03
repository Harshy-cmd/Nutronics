// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, Root } from "react-dom/client";
import { HealthRecords } from "../pages/HealthRecords";
import { validateRecordFileClient } from "../components/healthRecords/UploadDropzone";
import { buildMultiPagePdfFromJpegs } from "../components/healthRecords/pdfBuilder";
import type { HealthRecordItem, HealthRecordListResponse } from "../components/healthRecords/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_RECORDS: HealthRecordItem[] = [
  {
    id: 1,
    title: "Complete Blood Count",
    category: "lab_report",
    recordDate: "2026-11-29",
    doctorName: "Dr. A. Rao",
    tags: ["routine", "annual"],
    notes: "Fasting sample",
    mimeType: "text/plain",
    sizeBytes: 1420,
    pageCount: 1,
    starred: true,
    extractedValues: [
      { name: "Hemoglobin", value: "13.4", unit: "g/dL", status: "normal", verified: false },
      { name: "WBC", value: "6.8", unit: "K/uL", status: "normal", verified: true },
    ],
    hasPreview: true,
    isLegacy: false,
    deletedAt: null,
    restoreExpiresAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    activeSharesCount: 1,
  },
  {
    id: 2,
    title: "Metformin 500 mg",
    category: "prescription",
    recordDate: "2026-11-02",
    doctorName: "Dr. S. Iyer",
    tags: ["diabetes"],
    notes: "",
    mimeType: "application/pdf",
    sizeBytes: 51200,
    pageCount: 1,
    starred: false,
    extractedValues: null,
    hasPreview: true,
    isLegacy: false,
    deletedAt: null,
    restoreExpiresAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    activeSharesCount: 0,
  },
];

describe("HealthRecords Vault UI (Stage 2)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.setItem("nutronics_token", "mock-token");
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 });
    (globalThis as any).URL.createObjectURL = vi.fn(() => "blob:mock");
    (globalThis as any).URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  function mockFetch(overrides?: {
    records?: HealthRecordItem[];
    failList?: boolean;
  }) {
    let list = [...(overrides?.records ?? SAMPLE_RECORDS)];

    const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/patient/health-records?") && (!init?.method || init.method === "GET")) {
        if (overrides?.failList) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ error: "Database unavailable" }),
          } as Response;
        }
        const qs = new URLSearchParams(u.split("?")[1] || "");
        const search = (qs.get("search") || "").toLowerCase();
        const cat = qs.get("category") || "all";
        const filtered = list.filter((r) => {
          if (cat !== "all" && r.category !== cat) return false;
          if (search && !r.title.toLowerCase().includes(search)) return false;
          return true;
        });
        const body: HealthRecordListResponse = {
          records: filtered,
          total: filtered.length,
          page: 1,
          limit: 15,
          totalPages: 1,
          counts: {
            all: list.length,
            lab_report: list.filter((r) => r.category === "lab_report").length,
            prescription: list.filter((r) => r.category === "prescription").length,
            imaging: 0,
            vaccine: 0,
            insurance: 0,
            other: 0,
            starred: list.filter((r) => r.starred).length,
            deleted: 0,
          },
          doctors: ["Dr. A. Rao", "Dr. S. Iyer"],
          activeShareCount: 1,
        };
        return { ok: true, status: 200, json: async () => body } as Response;
      }

      if (u.endsWith("/patient/health-records/insights")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            trends: [
              {
                metric: "HbA1c",
                unit: "%",
                points: [
                  { recordId: 10, date: "2026-08-12", value: 6.8, unit: "%", title: "Aug Panel" },
                  { recordId: 1, date: "2026-11-29", value: 6.1, unit: "%", title: "Nov Panel" },
                ],
              },
            ],
            needsAttention: [
              {
                id: "lipid-due",
                title: "Lipid panel due",
                message: "Lipid panel is due again in 2 weeks.",
                daysAgo: 170,
              },
            ],
            emergencySummary: {
              patientName: "Aarav Sharma",
              age: 42,
              bloodGroup: "O+",
              allergies: ["Peanuts"],
              conditions: ["Type 2 Diabetes"],
              medicines: ["Metformin 500mg (08:00)"],
              emergencyContact: { name: "Priya Sharma", phone: "+91 98765 43210", relationship: "Spouse" },
            },
          }),
        } as Response;
      }

      if (u.endsWith("/preview")) {
        return {
          ok: true,
          status: 200,
          blob: async () => new Blob(["Hemoglobin: 13.4 g/dL"], { type: "text/plain" }),
        } as Response;
      }

      if (u.match(/\/patient\/health-records\/\d+$/) && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        list[0] = { ...list[0], ...body };
        return { ok: true, status: 200, json: async () => ({ record: list[0] }) } as Response;
      }

      if (u.match(/\/patient\/health-records\/\d+$/) && init?.method === "DELETE") {
        list = list.slice(1);
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }

      if (u.match(/\/patient\/health-records\/\d+\/restore$/) && init?.method === "POST") {
        list = [...SAMPLE_RECORDS];
        return { ok: true, status: 200, json: async () => ({ ok: true, record: list[0] }) } as Response;
      }

      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });

    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("renders summary, category chips, records table, and detail panel with extracted values", async () => {
    mockFetch();
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(container.querySelector('[data-testid="records-summary"]')?.textContent).toContain("2 documents");
    expect(container.querySelector('[data-testid="category-chip-lab_report"]')?.textContent).toContain("Lab reports 1");
    expect(container.querySelector('[data-testid="records-table"]')?.textContent).toContain("Complete Blood Count");
    expect(container.querySelector('[data-testid="detail-extracted-values"]')?.textContent).toContain("Hemoglobin 13.4 g/dL");
    expect(container.querySelector('[data-testid="detail-extracted-values"]')?.textContent).toContain("Extracted, please verify");
  });

  it("requires confirmation before delete, shows undo toast, and restores on Undo", async () => {
    const fetchMock = mockFetch();
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const delBtn = container.querySelector('[data-testid="detail-delete-button"]') as HTMLButtonElement;
    act(() => delBtn.click());

    const confirmBtn = container.querySelector('[data-testid="confirm-delete-button"]') as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();

    await act(async () => {
      confirmBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(container.querySelector('[data-testid="delete-undo-toast"]')).not.toBeNull();
    const undoBtn = container.querySelector('[data-testid="undo-delete-button"]') as HTMLButtonElement;
    await act(async () => {
      undoBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(
      fetchMock.mock.calls.some(([u, init]) =>
        String(u).endsWith("/restore") && init?.method === "POST"
      )
    ).toBe(true);
  });

  it("shows empty state when 0 records and error state with retry on failure", async () => {
    mockFetch({ records: [] });
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="records-empty"]')).not.toBeNull();

    mockFetch({ failList: true });
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="records-error"]')).not.toBeNull();
  });

  it("validates wrong file type and >20MB oversize files on the client", () => {
    const exe = new File(["MZ"], "malware.exe", { type: "application/octet-stream" });
    expect(validateRecordFileClient(exe)).toContain("Wrong file type");

    const big = new File(["a"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 21 * 1024 * 1024 });
    expect(validateRecordFileClient(big)).toContain("too large");

    const ok = new File(["hello"], "notes.txt", { type: "text/plain" });
    expect(validateRecordFileClient(ok)).toBeNull();
  });

  it("combines multiple JPEG pages into a single valid multi-page PDF", async () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdfBlob = buildMultiPagePdfFromJpegs([
      { jpegBytes: fakeJpeg, width: 600, height: 800 },
      { jpegBytes: fakeJpeg, width: 600, height: 800 },
    ]);
    expect(pdfBlob.type).toBe("application/pdf");
    const text = new TextDecoder("latin1").decode(await pdfBlob.arrayBuffer());
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");
  });

  it("opens camera modal and shows friendly fallback when camera permission is denied", async () => {
    mockFetch();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          const err = new Error("Permission denied");
          err.name = "NotAllowedError";
          throw err;
        }),
      },
    });

    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const scanBtn = container.querySelector('[data-testid="scan-camera-button"]') as HTMLButtonElement;
    await act(async () => {
      scanBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(container.querySelector('[data-testid="camera-capture-modal"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="camera-fallback-notice"]')?.textContent).toContain(
      "Camera permission was denied"
    );
    expect(container.querySelector('[data-testid="camera-fallback-input"]')).not.toBeNull();
  });

  it("opens upload modal and displays assistive extracted values marked 'Extracted, please verify'", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/patient/health-records/extract") && init?.method === "POST") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ name: "HbA1c", value: "6.1", unit: "%", status: "unknown", verified: false }],
            status: "ok",
            notice: "Extracted, please verify",
          }),
        } as Response;
      }
      if (u.includes("/patient/health-records?")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            records: [],
            total: 0,
            page: 1,
            limit: 15,
            totalPages: 1,
            counts: { all: 0, lab_report: 0, prescription: 0, imaging: 0, vaccine: 0, insurance: 0, other: 0, starred: 0, deleted: 0 },
            doctors: [],
            activeShareCount: 0,
          }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const uploadBtn = container.querySelector('[data-testid="upload-record-button"]') as HTMLButtonElement;
    act(() => uploadBtn.click());

    const modalFileInput = container.querySelector('[data-testid="modal-file-input"]') as HTMLInputElement;
    const txtFile = new File(["HbA1c: 6.1 %"], "lab.txt", { type: "text/plain" });
    Object.defineProperty(modalFileInput, "files", { configurable: true, value: [txtFile] });
    await act(async () => {
      modalFileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const extractBtn = container.querySelector('[data-testid="modal-extract-button"]') as HTMLButtonElement;
    await act(async () => {
      extractBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    const editor = container.querySelector('[data-testid="extracted-values-editor"]');
    expect(editor).not.toBeNull();
    expect(editor?.textContent).toContain("Extracted, please verify");
    expect((editor?.querySelector('input[aria-label="Test name 1"]') as HTMLInputElement)?.value).toBe("HbA1c");
  });

  it("renders Timeline view grouped by month with lab summary, HbA1c trend, emergency QR modal, and needs attention", async () => {
    mockFetch();
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const timelineBtn = container.querySelector('[data-testid="view-toggle-timeline"]') as HTMLButtonElement;
    await act(async () => {
      timelineBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });

    const timeline = container.querySelector('[data-testid="timeline-view"]');
    expect(timeline).not.toBeNull();
    expect(timeline?.textContent).toContain("NOVEMBER 2026");
    expect(container.querySelector('[data-testid="timeline-lab-summary-1"]')?.textContent).toContain(
      "Hemoglobin 13.4 g/dL · WBC 6.8 K/uL"
    );
    expect(container.querySelector('[data-testid="insights-trend-card"]')?.textContent).toContain(
      "HbA1c trend"
    );
    expect(container.querySelector('[data-testid="insights-emergency-card"]')?.textContent).toContain(
      "O+"
    );
    expect(container.querySelector('[data-testid="insights-attention-card"]')?.textContent).toContain(
      "Lipid panel is due again in 2 weeks."
    );

    const shareSummaryBtn = container.querySelector(
      '[data-testid="share-emergency-summary-button"]'
    ) as HTMLButtonElement;
    await act(async () => {
      shareSummaryBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="emergency-qr-modal"]')).not.toBeNull();
  });

  it("opens ShareRecordModal, creates an expiring share link, shows access logs, and revokes access", async () => {
    let sharesList: any[] = [
      {
        id: "share-existing-1",
        recordId: 1,
        recipientLabel: "Dr. A. Rao",
        expiresAt: "2026-12-10T00:00:00.000Z",
        revokedAt: null,
        createdAt: "2026-12-03T09:00:00.000Z",
        isActive: true,
        accessCount: 1,
        lastAccessedAt: "2026-12-03T09:05:00.000Z",
        logs: [{ id: 1, accessedAt: "2026-12-03T09:05:00.000Z", action: "view", ipAddress: null, userAgent: null }],
      },
    ];

    const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/patient/health-records?")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            records: SAMPLE_RECORDS,
            total: 2,
            page: 1,
            limit: 15,
            totalPages: 1,
            counts: { all: 2, lab_report: 1, prescription: 1, imaging: 0, vaccine: 0, insurance: 0, other: 0, starred: 1, deleted: 0 },
            doctors: ["Dr. A. Rao"],
            activeShareCount: sharesList.filter((s) => s.isActive).length,
          }),
        } as Response;
      }
      if (u.endsWith("/preview")) {
        return { ok: true, status: 200, blob: async () => new Blob(["CBC"], { type: "text/plain" }) } as Response;
      }
      if (u.endsWith("/shares") && (!init?.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => ({ shares: sharesList }) } as Response;
      }
      if (u.endsWith("/shares") && init?.method === "POST") {
        const created = {
          id: "share-new-2",
          recordId: 1,
          recipientLabel: "Dr. Meera",
          expiresAt: "2026-12-10T00:00:00.000Z",
          revokedAt: null,
          createdAt: "2026-12-03T09:10:00.000Z",
          isActive: true,
          accessCount: 0,
          lastAccessedAt: null,
          logs: [],
        };
        sharesList = [created, ...sharesList];
        return {
          ok: true,
          status: 201,
          json: async () => ({
            share: created,
            token: "tok123",
            shareUrl: "/api/shared/health-records/tok123/view",
          }),
        } as Response;
      }
      if (u.includes("/shares/") && init?.method === "DELETE") {
        sharesList = sharesList.map((s) =>
          u.endsWith(s.id) ? { ...s, isActive: false, revokedAt: "2026-12-03T09:15:00.000Z" } : s
        );
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fn);

    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const shareBtn = container.querySelector('[data-testid="detail-share-button"]') as HTMLButtonElement;
    await act(async () => {
      shareBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(container.querySelector('[data-testid="share-record-modal"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="shares-access-list"]')?.textContent).toContain("Dr. A. Rao");
    expect(container.querySelector('[data-testid="shares-access-list"]')?.textContent).toContain("1 access");

    const createBtn = container.querySelector('[data-testid="create-share-link-button"]') as HTMLButtonElement;
    await act(async () => {
      createBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="generated-share-link-box"]')).not.toBeNull();

    const revokeBtn = container.querySelector('[data-testid="revoke-share-share-existing-1"]') as HTMLButtonElement;
    await act(async () => {
      revokeBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="share-entry-share-existing-1"]')?.textContent).toContain("Revoked");
  });

  it("filters by category chip and search input, and shows no-results state with clear button", async () => {
    mockFetch();
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const rxChip = container.querySelector('[data-testid="category-chip-prescription"]') as HTMLButtonElement;
    await act(async () => {
      rxChip.click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="records-table"]')?.textContent).toContain("Metformin 500 mg");
    expect(container.querySelector('[data-testid="records-table"]')?.textContent).not.toContain("Complete Blood Count");

    const searchInput = container.querySelector('[data-testid="records-search-input"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(searchInput, "NonexistentQuery");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      searchInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 280));
    });
    expect(container.querySelector('[data-testid="records-no-results"]')).not.toBeNull();
  });

  it("handles camera ALLOWED flow and mobile 360px sheet behavior cleanly", async () => {
    mockFetch();
    const stopMock = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopMock }],
          getVideoTracks: () => [{ stop: stopMock, getCapabilities: () => ({ torch: false }) }],
        })),
      },
    });

    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 360 });
    await act(async () => {
      root.render(<HealthRecords notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // At 360px, full-screen detail sheet must NOT auto-open on initial mount
    expect(container.querySelector('[data-testid="record-detail-mobile-sheet"]')).toBeNull();

    // Opening camera modal with permission allowed reaches active Step 1 with Take photo button
    const scanBtn = container.querySelector('[data-testid="scan-camera-button"]') as HTMLButtonElement;
    await act(async () => {
      scanBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="take-photo-button"]')).not.toBeNull();
  });
});
