// Proposed terms as checkboxes: the person ticks what the known issue rests on (SPEC 8.5).
import React from "react";
import { Checkbox, Stack } from "@forge/react";
import { supportFragment } from "../../domain/text/cardLines.js";

export const TermsPicker = ({ terms, ticked, onChange, tz }) => (
  <Stack space="space.050">
    {terms.map((s, i) => (
      <Checkbox
        key={i}
        value={String(i)}
        label={supportFragment(s, tz)}
        isChecked={ticked.includes(i)}
        onChange={() => onChange(ticked.includes(i) ? ticked.filter((x) => x !== i) : [...ticked, i])}
      />
    ))}
  </Stack>
);

export const tickedTerms = (terms, ticked) => terms.filter((_, i) => ticked.includes(i));
