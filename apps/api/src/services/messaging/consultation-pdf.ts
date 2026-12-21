import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

const exec = promisify(execFile);
let activeGenerations = 0;

function escapeLatex(text: string): string {
  const replacements: Record<string, string> = {
    '\\': '\\textbackslash{}',
    '{': '\\{',
    '}': '\\}',
    '$': '\\$',
    '&': '\\&',
    '#': '\\#',
    '%': '\\%',
    '_': '\\_',
    '~': '\\textasciitilde{}',
    '^': '\\textasciicircum{}',
  };

  return text.replace(
    /[\\{}$&#%_~^]/g,
    char => replacements[char]
  );
}

function formatText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line =>
      line.split(/([\u0900-\u097F\u200C\u200D]+)/u)
        .map(part =>
          /[\u0900-\u097F]/u.test(part)
            ? `{\\hindifont ${escapeLatex(part)}}`
            : escapeLatex(part)
        ).join('')
    ).join('\\par\n');
}

export async function generateConsultationPdf(
  customerName: string,
  answer: string
): Promise<Buffer> {
  if (activeGenerations >= 2) {
    throw new Error('PDF generator is busy');
  }

  activeGenerations++;

  try {
    return await renderConsultationPdf(customerName, answer);
  } finally {
    activeGenerations--;
  }
}

async function renderConsultationPdf(
  customerName: string,
  answer: string
): Promise<Buffer> {
  if (!answer.trim() || answer.length > 20000) {
    throw new Error('Invalid consultation answer length');
  }

  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'as-consultation-')
  );

  try {
    const source = String.raw`
\documentclass[12pt,a4paper]{article}
\usepackage[margin=22mm]{geometry}
\usepackage{fontspec}
\usepackage{xcolor}
\usepackage{fancyhdr}
\setmainfont{Noto Sans}
\newfontfamily\hindifont[
Script=Devanagari,Language=Hindi
]{Noto Sans Devanagari}
\definecolor{brand}{HTML}{782D25}
\setlength{\parindent}{0pt}
\setlength{\parskip}{6pt}
\setlength{\headheight}{16pt}
\pagestyle{fancy}
\fancyhf{}
\fancyhead[L]{Astro Sushil}
\fancyfoot[L]{By Astro Sushil}
\fancyfoot[R]{\thepage}
\begin{document}
\begin{center}
{\LARGE\bfseries\color{brand} Astro Sushil}

\vspace{4mm}
{\Large Personalized Consultation Response}
\end{center}
\hrule
\vspace{5mm}
` + '\\textbf{Prepared for:} ' +
      formatText(customerName) +
      '\\par\\bigskip\n' +
      formatText(answer) +
      '\n\\end{document}';

    await fs.writeFile(
      path.join(dir, 'consultation.tex'),
      source,
      { mode: 0o600 }
    );

    await exec('xelatex', [
      '-no-shell-escape',
      '-interaction=nonstopmode',
      '-halt-on-error',
      'consultation.tex',
    ], {
      cwd: dir,
      timeout: 20000,
      killSignal: 'SIGKILL',
      maxBuffer: 16 * 1024 * 1024,
    });

    const log = await fs.readFile(
      path.join(dir, 'consultation.log'), 'utf8'
    );

    if (/Missing character:/i.test(log)) {
      throw new Error('Unsupported PDF characters');
    }

    const pdf = await fs.readFile(
      path.join(dir, 'consultation.pdf')
    );

    if (pdf.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error('Invalid consultation PDF');
    }

    return pdf;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
