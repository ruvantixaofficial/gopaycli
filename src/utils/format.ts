import chalk from "chalk";

export function printKV(label: string, value: string | number | boolean | undefined) {
  const lpad = chalk.dim(label.padEnd(20));
  console.log(`  ${lpad}: ${chalk.white(String(value ?? "-"))}`);
}

export function printHeader(title: string) {
  console.log();
  console.log(chalk.cyan.bold(`  ── ${title} ──`));
  console.log();
}

export function printError(msg: string) {
  console.error(chalk.red(`  ✗ ${msg}`));
}

export function printSuccess(msg: string) {
  console.log(chalk.green(`  ✓ ${msg}`));
}

export function printWarn(msg: string) {
  console.log(chalk.yellow(`  ⚠ ${msg}`));
}

export function printJSON(data: unknown) {
  console.log(JSON.stringify(data, null, 2));
}

export function formatRupiah(value: number | string): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR" }).format(n);
}

export function minorUnitsToRupiah(val: unknown): number {
  const n = typeof val === "string" ? parseFloat(val) : Number(val ?? 0);
  return Number.isFinite(n) ? n / 100 : 0;
}
