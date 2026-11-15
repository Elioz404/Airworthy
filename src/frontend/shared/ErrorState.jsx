// Error codes -> user text. Red is reserved for errors (SPEC 2).
import React from "react";
import { Button, SectionMessage, Text } from "@forge/react";
import { POLICY_BLOCKED_TEXT } from "../../domain/text/actionLines.js";

const MESSAGES = {
  POLICY_BLOCKED: POLICY_BLOCKED_TEXT,
  FORBIDDEN: "You don't have permission to change this issue.",
  NOT_FOUND: "This issue can't be read right now.",
  CONFLICT: "This changed since you opened it. Check now to see the latest.",
  PENDING_WRITE: "Jira didn't take the change, so the card is unchanged.",
  STORAGE_NOT_READY: "Setting up storage…",
  INVALID_INPUT: "Those terms can't be used. Check the versions and issues they name.",
};
export const errorText = (code) => MESSAGES[code] ?? "Can't check right now";

// `text` replaces the generic message when the caller knows the specific reason.
export const ErrorState = ({ code, text, onRetry }) => (
  <SectionMessage appearance={code === "POLICY_BLOCKED" ? "warning" : "error"}>
    <Text>{text ?? errorText(code)}</Text>
    {onRetry && (
      <Button appearance="subtle" onClick={onRetry}>
        Check now
      </Button>
    )}
  </SectionMessage>
);
