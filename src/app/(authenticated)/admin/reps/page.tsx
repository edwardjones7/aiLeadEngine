"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  Loader2,
  Trash2,
  UserPlus,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface SalesRep {
  id: string;
  name: string;
  email: string;
  status: string;
  createdAt: string;
  _count: { prospects: number };
}

export default function SalesRepsPage() {
  const [reps, setReps] = useState<SalesRep[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    fetchReps();
  }, []);

  async function fetchReps() {
    try {
      const res = await fetch("/api/admin/reps");
      if (res.ok) setReps(await res.json());
    } catch (e) {
      console.error("Error fetching reps:", e);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const res = await fetch("/api/admin/reps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Failed to add rep");
        return;
      }
      setDialogOpen(false);
      setName("");
      setEmail("");
      toast.success("Rep added");
      fetchReps();
    } catch {
      setFormError("An unexpected error occurred");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(rep: SalesRep) {
    const next = rep.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    try {
      const res = await fetch(`/api/admin/reps/${rep.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error();
      setReps((rs) =>
        rs.map((r) => (r.id === rep.id ? { ...r, status: next } : r))
      );
    } catch {
      toast.error("Couldn't update rep status");
    }
  }

  async function deleteRep(rep: SalesRep) {
    const rows = rep._count.prospects;
    const detail =
      rows > 0
        ? ` Their ${rows} sheet row${rows !== 1 ? "s" : ""} will move back to the house list.`
        : "";
    if (!window.confirm(`Remove ${rep.name}?${detail}`)) return;
    try {
      const res = await fetch(`/api/admin/reps/${rep.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      setReps((rs) => rs.filter((r) => r.id !== rep.id));
      toast.success("Rep removed");
    } catch {
      toast.error("Couldn't remove rep");
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sales Reps</h1>
          <p className="mt-1 text-sm text-gray-500">
            Reps work their outreach sheet from the portal. Add each rep with
            the email they use to sign into portal.elenos.ai.
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <UserPlus className="mr-2 h-4 w-4" />
              Add Rep
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Add Sales Rep</DialogTitle>
              <DialogDescription>
                The email must match their portal login. Invite them to the
                portal separately from the portal admin.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="rep-name" className="text-gray-700">
                  Name
                </Label>
                <Input
                  id="rep-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Matt Smith"
                  required
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rep-email" className="text-gray-700">
                  Portal Email
                </Label>
                <Input
                  id="rep-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="matt@example.com"
                  required
                />
              </div>
              {formError && (
                <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
                  {formError}
                </div>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || !name || !email}>
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving
                    </>
                  ) : (
                    "Add Rep"
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="border-gray-200 shadow-sm">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-gray-50/50">
                <TableHead className="pl-6">Name</TableHead>
                <TableHead>Portal Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Sheet Rows</TableHead>
                <TableHead>Added</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {reps.map((rep) => (
                <TableRow key={rep.id} className="hover:bg-gray-50">
                  <TableCell className="pl-6 font-medium text-gray-900">
                    {rep.name}
                  </TableCell>
                  <TableCell className="text-gray-500">{rep.email}</TableCell>
                  <TableCell>
                    <button onClick={() => toggleStatus(rep)} title="Click to toggle">
                      <Badge
                        className={`border-0 text-xs ${
                          rep.status === "ACTIVE"
                            ? "bg-green-50 text-green-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {rep.status === "ACTIVE" ? (
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-green-500" />
                        ) : (
                          <XCircle className="mr-1 h-3.5 w-3.5 text-red-500" />
                        )}
                        {rep.status === "ACTIVE" ? "Active" : "Disabled"}
                      </Badge>
                    </button>
                  </TableCell>
                  <TableCell className="text-gray-600">
                    {rep._count.prospects}
                  </TableCell>
                  <TableCell className="text-xs text-gray-500">
                    {new Date(rep.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right pr-4">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => deleteRep(rep)}
                      className="h-7 w-7 p-0 text-gray-400 hover:text-red-600"
                      title="Remove rep"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {reps.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-12 text-center text-sm text-gray-400"
                  >
                    No reps yet — add your first one.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-[11px] text-gray-400">
        Disabling a rep blocks their portal sheet access without touching
        their rows. Deleting a rep returns their rows to the house list.
      </p>
    </div>
  );
}
