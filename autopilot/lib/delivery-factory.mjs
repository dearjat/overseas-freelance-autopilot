/**
 * AI Auto-Delivery Factory (DeepSeek + local uv Python venv)
 * 1. Inspects buyer sample files (CSV/Excel/PDF/TXT) inside an isolated job directory
 * 2. Calls DeepSeek to generate solve.py + README.txt + English delivery message
 * 3. Runs solve.py in local Python venv with timeout + automatic self-healing retry on error
 * 4. Packages output files + solve.py + README.txt into delivery_bundle.zip
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { generateDeliverySolution } from "./deepseek.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DELIVERIES_ROOT = path.resolve(__dirname, "..", "deliveries");
const PYTHON_EXE = path.resolve(__dirname, "..", "..", "portfolio-demos", ".venv", "Scripts", "python.exe");

async function inspectInputDir(inputDir) {
  const files = fs.readdirSync(inputDir).filter((f) => !f.startsWith("."));
  if (files.length === 0) return "(No input files provided; generate sample input or standalone script per spec)";

  const inspectorPy = `
import sys, pathlib, pandas as pd, pdfplumber
inp = pathlib.Path(sys.argv[1])
for p in sorted(inp.iterdir()):
    if not p.is_file(): continue
    print(f"=== FILE: {p.name} ({p.stat().st_size} bytes) ===")
    ext = p.suffix.lower()
    try:
        if ext in ('.csv', '.tsv', '.txt'):
            lines = p.read_text(encoding='utf-8', errors='replace').splitlines()[:15]
            print("\\n".join(lines))
        elif ext in ('.xlsx', '.xls'):
            xl = pd.ExcelFile(p)
            print("Sheets:", xl.sheet_names)
            for s in xl.sheet_names[:3]:
                df = xl.parse(s).head(8)
                print(f"-- Sheet {s} ({len(df)} preview rows) --")
                print(df.to_string())
        elif ext == '.pdf':
            with pdfplumber.open(p) as pdf:
                print(f"Pages: {len(pdf.pages)}")
                for i, page in enumerate(pdf.pages[:2]):
                    print(f"-- Page {i+1} --")
                    print((page.extract_text() or '')[:1200])
        else:
            print("(Binary/other file)")
    except Exception as e:
        print(f"(Inspect error: {e})")
`;

  try {
    const { stdout } = await execFileAsync(PYTHON_EXE, ["-c", inspectorPy, inputDir], {
      timeout: 20000,
      maxBuffer: 1024 * 1024,
    });
    return stdout.slice(0, 6000);
  } catch (err) {
    return `Files present: ${files.join(", ")} (preview error: ${err.message})`;
  }
}

async function runSolveScript(jobDir, inputDir, outputDir) {
  const solvePath = path.join(jobDir, "solve.py");
  try {
    const { stdout, stderr } = await execFileAsync(PYTHON_EXE, [solvePath, inputDir, outputDir], {
      cwd: jobDir,
      timeout: 35000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const outFiles = fs.readdirSync(outputDir).filter((f) => !f.startsWith("."));
    return { ok: outFiles.length > 0, stdout, stderr, outFiles };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout || "",
      stderr: (err.stderr || "") + "\n" + err.message,
      outFiles: fs.existsSync(outputDir) ? fs.readdirSync(outputDir) : [],
    };
  }
}

async function createZipBundle(jobDir, outputDir) {
  const bundleDir = path.join(jobDir, "bundle_staging");
  const zipPath = path.join(jobDir, "delivery_bundle.zip");
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.rmSync(zipPath, { force: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  // Copy all output files + solve.py + README.txt
  for (const f of fs.readdirSync(outputDir)) {
    fs.copyFileSync(path.join(outputDir, f), path.join(bundleDir, f));
  }
  for (const extra of ["solve.py", "README.txt"]) {
    const src = path.join(jobDir, extra);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(bundleDir, extra));
  }

  await execFileAsync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path "${bundleDir}\\*" -DestinationPath "${zipPath}" -Force`,
    ],
    { timeout: 20000 }
  );
  fs.rmSync(bundleDir, { recursive: true, force: true });
  return zipPath;
}

/**
 * End-to-end delivery builder:
 * inputFiles: Array<{ name: string, buffer: Buffer }>
 */
export async function buildDeliveryJob({ title = "Client Task", taskSpec, inputFiles = [] }) {
  fs.mkdirSync(DELIVERIES_ROOT, { recursive: true });
  const jobId = "job_" + new Date().toISOString().replace(/[:.T-]/g, "").slice(0, 14);
  const jobDir = path.join(DELIVERIES_ROOT, jobId);
  const inputDir = path.join(jobDir, "input");
  const outputDir = path.join(jobDir, "output");
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  for (const f of inputFiles) {
    const safeName = path.basename(f.name).replace(/[^\w.\-() ]/g, "_");
    fs.writeFileSync(path.join(inputDir, safeName), f.buffer);
  }

  const inputFileSummaries = await inspectInputDir(inputDir);
  let lastError = null;
  let solution = null;
  let execResult = null;
  let attempts = 0;

  for (let i = 1; i <= 2; i++) {
    attempts = i;
    solution = await generateDeliverySolution({
      taskSpec,
      inputFileSummaries,
      previousError: lastError,
    });

    fs.writeFileSync(path.join(jobDir, "solve.py"), solution.solve_py || "", "utf8");
    fs.writeFileSync(path.join(jobDir, "README.txt"), solution.readme_txt || "", "utf8");
    fs.writeFileSync(path.join(jobDir, "delivery_message.txt"), solution.delivery_message || "", "utf8");

    // Clean outputDir before each run
    for (const f of fs.readdirSync(outputDir)) {
      fs.rmSync(path.join(outputDir, f), { recursive: true, force: true });
    }

    execResult = await runSolveScript(jobDir, inputDir, outputDir);
    if (execResult.ok) break;
    lastError = `STDOUT:\n${execResult.stdout}\nSTDERR:\n${execResult.stderr}\n(Note: output directory must contain at least 1 output file)`;
  }

  let zipPath = null;
  if (execResult?.ok) {
    zipPath = await createZipBundle(jobDir, outputDir);
  }

  const record = {
    jobId,
    title,
    createdAt: new Date().toISOString(),
    success: !!execResult?.ok,
    attempts,
    jobDir,
    zipPath,
    outputFiles: execResult?.outFiles || [],
    stdout: (execResult?.stdout || "").slice(0, 2000),
    stderr: (execResult?.stderr || "").slice(0, 1500),
    deliveryMessage: solution?.delivery_message || "",
    zhReviewNotes: solution?.zh_review_notes || "",
    readmeTxt: solution?.readme_txt || "",
  };

  fs.writeFileSync(path.join(jobDir, "result.json"), JSON.stringify(record, null, 2), "utf8");
  return record;
}

export function listDeliveryJobs() {
  if (!fs.existsSync(DELIVERIES_ROOT)) return [];
  const dirs = fs.readdirSync(DELIVERIES_ROOT).sort().reverse();
  const out = [];
  for (const d of dirs.slice(0, 20)) {
    const rpath = path.join(DELIVERIES_ROOT, d, "result.json");
    if (fs.existsSync(rpath)) {
      try {
        out.push(JSON.parse(fs.readFileSync(rpath, "utf8")));
      } catch {}
    }
  }
  return out;
}
