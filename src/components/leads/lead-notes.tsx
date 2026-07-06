"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { StickyNote, Loader2, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface LeadNotesProps {
  leadId: string;
  initialNotes: string;
}

export function LeadNotes({ leadId, initialNotes }: LeadNotesProps) {
  const [notes, setNotes] = useState(initialNotes);
  const [savedNotes, setSavedNotes] = useState(initialNotes);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const dirty = notes !== savedNotes;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "Failed to save notes");
        return;
      }
      setSavedNotes(notes);
      toast.success("Notes saved");
      router.refresh();
    } catch {
      toast.error("Network error while saving notes");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-gray-200 shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center justify-between text-base">
          <span className="flex items-center gap-2">
            <StickyNote className="h-4 w-4 text-gray-500" />
            Notes
          </span>
          <Button size="sm" onClick={save} disabled={saving || !dirty}>
            {saving ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="mr-2 h-3.5 w-3.5" />
            )}
            {dirty ? "Save" : "Saved"}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Call prep, context, reminders — anything worth knowing before dialing."
          rows={3}
          maxLength={2000}
          className="text-sm"
        />
        <p className="mt-2 text-xs text-gray-400">
          These notes fill the Prospect Notes column when you push this lead to
          the outreach sheet.
        </p>
      </CardContent>
    </Card>
  );
}
