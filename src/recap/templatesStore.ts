import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { db, functions, storage } from "../core/firebase";
import { toFirestoreSafe } from "./draftsStore";
import type { RecapTemplate, RecapTemplateExample } from "./types";

const templatesCol = () => collection(db, "recapApp", "main", "templates");
const templateRef = (templateId: string) => doc(db, "recapApp", "main", "templates", templateId);

export const STARTER_TEMPLATES: Omit<RecapTemplate, "createdAt" | "updatedAt" | "updatedBy">[] = [
  {
    id: "post-well-drilling-fluid-recap",
    docType: "recap",
    name: "Post-Well Drilling Fluid Recap",
    description: "Single-well client recap with KPI strip, location map, 3D & 2D wellbore, cost breakdown & lessons learned.",
    instructions: [
      "1. Sections, in this order: Header -> KPI Strip -> Well Information -> Location Map -> 3D Wellbore + 2D Directional & Casing Schematic -> Mud Properties by Interval -> Manual Page Break -> Cost Breakdown (Stacked Bar + Daily vs. Cumulative Combo) -> Top Products (Horizontal Bar + Table) -> Offset Comparison -> Lessons Learned & Recommendations.",
      "2. Tone: executive and client-ready. Short paragraphs, confident, factual. No filler.",
      "3. KPI calculations: Total Mud Cost = sum of product usage x price + services; Cost per metre = Total Mud Cost / MD; Days = report count or TD date - spud date; Losses in m3.",
      '4. Customer-facing rules: real UniqEnergy logo in the header; call our wells "UniqEnergy wells"; show the year on every date; rig labels as short drilling company + rig number (e.g. "Precision 22").',
      "5. Match the reference examples in structure and style, but write fresh content for the well. Never copy example numbers or well names.",
      "6. Layout: keep tables, charts, and maps together on one page; use a manual page break before Cost Breakdown.",
    ].join("\n"),
    examples: [],
  },
  {
    id: "multi-well-pad-comparison",
    docType: "recap",
    name: "Multi-Well Pad Comparison",
    description: "Side-by-side cost, mud properties, Depth vs. Days & offset benchmarks across 2-4 wells.",
    instructions: [
      "1. Sections: Header -> Pad Executive KPI Strip (Total Pad Cost, Avg Cost/m, Avg Days, Total Losses) -> Pad Comparison Table -> Location Map (all pad wells + offsets) -> Manual Page Break -> Depth vs. Days Multi-Series Line Chart -> Cost by Well Stacked Bar Chart -> Top Products Across Pad (Horizontal Bar) -> Key Takeaways & Next-Pad Recommendations.",
      "2. Highlight variance between the best-performing and highest-cost well on the pad with clear operational reasons.",
      '3. Customer-facing rules: call our wells "UniqEnergy wells", include the year on every date, format rigs as "<Short Drilling Co> <Rig #>", and never mention AI or internal databases.',
      "4. Match any uploaded reference examples in structure and tone while pulling fresh numbers for the requested wells.",
    ].join("\n"),
    examples: [],
  },
];

function templateFromData(id: string, raw: Record<string, unknown>): RecapTemplate {
  const examples = Array.isArray(raw.examples)
    ? (raw.examples as Record<string, unknown>[]).map((ex) => ({
        id: String(ex.id || ""),
        name: String(ex.name || "example.pdf"),
        storagePath: String(ex.storagePath || ""),
        sizeBytes: typeof ex.sizeBytes === "number" ? ex.sizeBytes : undefined,
        pageCount: Number(ex.pageCount) || 0,
        extractedText: String(ex.extractedText || ""),
        uploadedAt: String(ex.uploadedAt || ""),
      }))
    : [];
  return {
    id,
    docType: "recap",
    name: String(raw.name || "Untitled Template"),
    description: String(raw.description || ""),
    instructions: String(raw.instructions || ""),
    examples,
    createdAt: String(raw.createdAt || ""),
    updatedAt: String(raw.updatedAt || ""),
    updatedBy: String(raw.updatedBy || ""),
  };
}

export function newTemplateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tpl_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Lists company Recap templates. If empty and caller is an admin, seeds the 2 starter templates once. */
export async function listTemplates(options?: { seedIfAdmin?: boolean; updatedBy?: string }): Promise<RecapTemplate[]> {
  const q = query(templatesCol(), orderBy("name", "asc"));
  const snap = await getDocs(q);
  if (!snap.empty) {
    return snap.docs.map((d) => templateFromData(d.id, d.data() || {}));
  }
  const now = new Date().toISOString();
  const seeded: RecapTemplate[] = STARTER_TEMPLATES.map((tpl) => ({
    ...tpl,
    createdAt: now,
    updatedAt: now,
    updatedBy: options?.updatedBy || "UniqEnergy",
  }));
  if (options?.seedIfAdmin) {
    await Promise.all(
      seeded.map((tpl) => setDoc(templateRef(tpl.id), toFirestoreSafe(tpl) as Record<string, unknown>))
    ).catch(() => { /* non-fatal if rules deny */ });
  }
  return seeded;
}

export async function loadTemplate(templateId: string): Promise<RecapTemplate | null> {
  const snap = await getDoc(templateRef(templateId));
  if (snap.exists()) return templateFromData(snap.id, snap.data() || {});
  const starter = STARTER_TEMPLATES.find((s) => s.id === templateId);
  if (!starter) return null;
  const now = new Date().toISOString();
  return { ...starter, createdAt: now, updatedAt: now, updatedBy: "UniqEnergy" };
}

export async function saveTemplate(
  tpl: Omit<RecapTemplate, "updatedAt" | "updatedBy" | "createdAt"> & { createdAt?: string },
  updatedBy: string
): Promise<RecapTemplate> {
  const now = new Date().toISOString();
  const record: RecapTemplate = {
    ...tpl,
    docType: "recap",
    name: tpl.name.trim() || "Untitled Template",
    description: tpl.description.trim(),
    instructions: tpl.instructions,
    examples: tpl.examples || [],
    createdAt: tpl.createdAt || now,
    updatedAt: now,
    updatedBy,
  };
  await setDoc(templateRef(record.id), toFirestoreSafe(record) as Record<string, unknown>, { merge: true });
  return record;
}

export async function deleteTemplate(tpl: RecapTemplate): Promise<void> {
  await Promise.all(
    (tpl.examples || [])
      .filter((ex) => ex.storagePath)
      .map((ex) => deleteObject(ref(storage, ex.storagePath)).catch(() => { /* ignore missing */ }))
  );
  await deleteDoc(templateRef(tpl.id));
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || "");
      const idx = s.indexOf(",");
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error("Could not read PDF file."));
    reader.readAsDataURL(file);
  });
}

export async function uploadTemplateExamplePdf(templateId: string, file: File): Promise<RecapTemplateExample> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("Reference PDF must be under 20 MB.");
  }
  const exampleId = `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "example.pdf";
  const storagePath = `recapApp/templates/${templateId}/${exampleId}_${safeName}`;

  await uploadBytes(ref(storage, storagePath), file, { contentType: "application/pdf" });

  const base64 = await fileToBase64(file);
  const extract = httpsCallable<{ base64: string; name: string }, { text: string; pageCount: number }>(
    functions,
    "recapExtractTemplatePdf",
    { timeout: 60_000 }
  );
  const res = await extract({ base64, name: file.name });

  return {
    id: exampleId,
    name: file.name,
    storagePath,
    sizeBytes: file.size,
    pageCount: Number(res.data?.pageCount) || 0,
    extractedText: String(res.data?.text || ""),
    uploadedAt: new Date().toISOString(),
  };
}

export async function deleteTemplateExamplePdf(storagePath: string): Promise<void> {
  if (!storagePath) return;
  await deleteObject(ref(storage, storagePath)).catch(() => { /* ignore if already removed */ });
}
