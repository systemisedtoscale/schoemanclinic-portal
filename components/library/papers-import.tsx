"use client";

import * as React from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { importPapers, type PapersImportState } from "@/lib/library/actions";
import { MAX_PAPERS_CHARS } from "@/lib/library/papers-import";

const SHOWN = 20;

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <Alert variant="warning">
      <AlertDescription>
        <p>{title}</p>
        <ul className="list-disc pl-5">
          {lines.slice(0, SHOWN).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {lines.length > SHOWN ? <p>And {lines.length - SHOWN} more.</p> : null}
      </AlertDescription>
    </Alert>
  );
}

/** Paste the list of papers or choose a CSV file. It is checked and shown first, and saved only when confirmed. */
export function PapersImportForm() {
  const [text, setText] = React.useState("");
  const [fileNote, setFileNote] = React.useState<string>();
  const [checked, setChecked] = React.useState<string | null>(null);
  const [state, dispatch, pending] = React.useActionState(async (previous: PapersImportState, formData: FormData) => {
    const next = await importPapers(previous, formData);
    setChecked(String(formData.get("data") ?? ""));
    return next;
  }, {} as PapersImportState);

  const submit = (mode: "preview" | "import") => {
    const formData = new FormData();
    formData.set("mode", mode);
    formData.set("data", text);
    React.startTransition(() => dispatch(formData));
  };
  const preview = checked === text ? state.preview : undefined;
  const ready = Boolean(preview && preview.total > 0);

  return (
    <form onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-4">
      <p className="type-body">
        The first row names the columns: <strong>title</strong> is needed; <strong>authors, year, journal, topic, link</strong> are optional, and a <strong>DOI</strong> column works as a link. Any other column is ignored: the list holds references, never a paper&apos;s text. A paper already listed, with the same title and year, is brought up to date; nothing is deleted.
      </p>
      <Field id="papers-file" label="CSV file (optional)">
        <Input
          id="papers-file"
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (file.size > MAX_PAPERS_CHARS) return setFileNote("That file is too large (over 4 MB). Split the list into smaller files.");
            setFileNote(undefined);
            setText(await file.text());
          }}
        />
      </Field>
      <FormMessage state={{ error: fileNote }} />
      <Field id="papers-data" label="The list">
        <Textarea id="papers-data" rows={8} value={text} onChange={(event) => setText(event.target.value)} placeholder={"title,authors,year,journal,topic,link"} className="max-h-96 font-mono" />
      </Field>
      {preview ? (
        <>
          <Lines title={`${preview.skipped.length} ${preview.skipped.length === 1 ? "row is" : "rows are"} left out:`} lines={preview.skipped} />
          <Lines title={`${preview.notes.length} ${preview.notes.length === 1 ? "link" : "links"} could not be used:`} lines={preview.notes} />
        </>
      ) : null}
      {preview && ready ? (
        <>
          <p className="type-body">
            {preview.total.toLocaleString("en-GB")} {preview.total === 1 ? "paper" : "papers"} ready. The first {preview.sample.length}:
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Authors</TableHead>
                <TableHead>Year</TableHead>
                <TableHead>Journal</TableHead>
                <TableHead>Topic</TableHead>
                <TableHead>Link</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.sample.map((p) => (
                <TableRow key={`${p.title}-${p.year}`}>
                  <TableCell>{p.title}</TableCell>
                  <TableCell>{p.authors}</TableCell>
                  <TableCell className="tabular-nums">{p.year}</TableCell>
                  <TableCell>{p.journal}</TableCell>
                  <TableCell>{p.topic}</TableCell>
                  <TableCell>{p.link ? "Yes" : "None"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <FormMessage state={checked === text ? state : {}} />
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" loading={pending} onClick={() => submit("preview")}>
          Check the list
        </Button>
        {preview && ready ? (
          <Button type="button" loading={pending} onClick={() => submit("import")}>
            Import {preview.total.toLocaleString("en-GB")} {preview.total === 1 ? "paper" : "papers"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
