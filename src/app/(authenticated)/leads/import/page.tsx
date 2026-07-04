"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface ParsedRow {
  [key: string]: string;
}

const REQUIRED_FIELDS = ["firstName", "lastName", "companyName"];
const OPTIONAL_FIELDS = [
  "email",
  "phone",
  "title",
  "seniority",
  "companyDomain",
  "industry",
  "companySize",
  "companyLocation",
  "linkedinUrl",
];

export default function LeadsImportPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    errors: number;
  } | null>(null);

  const parseCSV = useCallback((text: string) => {
    const lines = text.split("\n").filter((line) => line.trim());
    if (lines.length < 2) return;

    const headerLine = lines[0];
    const csvHeaders = headerLine.split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
    setHeaders(csvHeaders);

    const parsedRows: ParsedRow[] = [];
    for (let i = 1; i < Math.min(lines.length, 101); i++) {
      const values = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
      const row: ParsedRow = {};
      csvHeaders.forEach((header, idx) => {
        row[header] = values[idx] || "";
      });
      parsedRows.push(row);
    }
    setRows(parsedRows);

    // Auto-map columns
    const autoMapping: Record<string, string> = {};
    const allFields = [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS];
    allFields.forEach((field) => {
      const match = csvHeaders.find(
        (h) =>
          h.toLowerCase().replace(/[_\s-]/g, "") ===
          field.toLowerCase().replace(/[_\s-]/g, "")
      );
      if (match) {
        autoMapping[field] = match;
      }
    });
    setMapping(autoMapping);
  }, []);

  const handleFile = useCallback(
    (f: File) => {
      if (!f.name.endsWith(".csv")) {
        toast.error("Please upload a CSV file.");
        return;
      }
      setFile(f);
      setImportResult(null);
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        parseCSV(text);
      };
      reader.readAsText(f);
    },
    [parseCSV]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const f = e.dataTransfer.files[0];
      if (f) handleFile(f);
    },
    [handleFile]
  );

  const handleImport = async () => {
    const missingFields = REQUIRED_FIELDS.filter((f) => !mapping[f]);
    if (missingFields.length > 0) {
      toast.error(`Please map required fields: ${missingFields.join(", ")}`);
      return;
    }

    setIsUploading(true);

    try {
      const mappedData = rows.map((row) => {
        const mapped: Record<string, string> = {};
        Object.entries(mapping).forEach(([field, csvColumn]) => {
          mapped[field] = row[csvColumn] || "";
        });
        return mapped;
      });

      const res = await fetch("/api/leads/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leads: mappedData }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Import failed");
        return;
      }

      setImportResult({
        imported: data.imported || rows.length,
        errors: data.errors || 0,
      });
      toast.success(`Successfully imported ${data.imported || rows.length} leads`);
    } catch {
      toast.error("Failed to import leads. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const resetImport = () => {
    setFile(null);
    setHeaders([]);
    setRows([]);
    setMapping({});
    setImportResult(null);
  };

  return (
    <div className="space-y-6">
      <Link
        href="/leads"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Leads
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-gray-900">Import Leads</h1>
        <p className="mt-1 text-sm text-gray-500">
          Upload a CSV file to import leads into the system.
        </p>
      </div>

      {importResult ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-12">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-50">
              <CheckCircle2 className="h-8 w-8 text-green-500" />
            </div>
            <h3 className="mt-4 text-lg font-semibold text-gray-900">
              Import Complete
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              {importResult.imported} leads imported successfully.
              {importResult.errors > 0 &&
                ` ${importResult.errors} rows had errors.`}
            </p>
            <div className="mt-6 flex gap-3">
              <Button variant="outline" onClick={resetImport}>
                Import More
              </Button>
              <Button onClick={() => router.push("/leads")}>View Leads</Button>
            </div>
          </CardContent>
        </Card>
      ) : !file ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-8">
            <div
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-12 transition-colors ${
                isDragging
                  ? "border-blue-400 bg-blue-50/50"
                  : "border-gray-200 bg-gray-50/30"
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <Upload className="h-10 w-10 text-gray-300" />
              <h3 className="mt-4 text-base font-medium text-gray-900">
                Drop your CSV file here
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                or click to browse files
              </p>
              <label className="mt-4">
                <input
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                  }}
                />
                <Button variant="outline" className="cursor-pointer" asChild>
                  <span>Choose File</span>
                </Button>
              </label>
            </div>

            <div className="mt-6 rounded-lg bg-gray-50 p-4">
              <h4 className="text-sm font-medium text-gray-700">
                Expected columns
              </h4>
              <div className="mt-2 flex flex-wrap gap-2">
                {REQUIRED_FIELDS.map((f) => (
                  <Badge key={f} variant="default" className="text-xs">
                    {f} *
                  </Badge>
                ))}
                {OPTIONAL_FIELDS.map((f) => (
                  <Badge key={f} variant="secondary" className="text-xs">
                    {f}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* File info */}
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50">
                  <FileSpreadsheet className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {file.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    {rows.length} rows | {headers.length} columns
                  </p>
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={resetImport}>
                <X className="h-4 w-4" />
              </Button>
            </CardContent>
          </Card>

          {/* Column Mapping */}
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Column Mapping</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[...REQUIRED_FIELDS, ...OPTIONAL_FIELDS].map((field) => (
                  <div key={field} className="space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-gray-600">
                      {field}
                      {REQUIRED_FIELDS.includes(field) && (
                        <span className="text-red-500">*</span>
                      )}
                      {mapping[field] && (
                        <CheckCircle2 className="h-3 w-3 text-green-500" />
                      )}
                    </label>
                    <select
                      value={mapping[field] || ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field]: e.target.value,
                        }))
                      }
                      className="w-full rounded-md border border-gray-200 bg-surface px-3 py-1.5 text-sm text-gray-700 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400"
                    >
                      <option value="">-- Select column --</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {REQUIRED_FIELDS.some((f) => !mapping[f]) && (
                <div className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2">
                  <AlertCircle className="h-4 w-4 text-amber-500" />
                  <p className="text-xs text-amber-700">
                    Please map all required fields before importing.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Preview */}
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Preview (first {Math.min(rows.length, 5)} rows)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-100">
                      {headers.slice(0, 8).map((h) => (
                        <th
                          key={h}
                          className="px-3 py-2 text-left font-medium text-gray-500"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((row, i) => (
                      <tr
                        key={i}
                        className="border-b border-gray-50"
                      >
                        {headers.slice(0, 8).map((h) => (
                          <td
                            key={h}
                            className="max-w-[150px] truncate px-3 py-2 text-gray-600"
                          >
                            {row[h] || "---"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3">
            <Button variant="outline" onClick={resetImport}>
              Cancel
            </Button>
            <Button onClick={handleImport} disabled={isUploading}>
              {isUploading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Importing...
                </>
              ) : (
                <>
                  <Upload className="mr-2 h-4 w-4" />
                  Import {rows.length} Leads
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
