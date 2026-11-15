// Renders text parts (strings and {user: accountId}) as one line; users through UI Kit `User`.
import React from "react";
import { Inline, Text, User } from "@forge/react";

export const Parts = ({ parts, size, color, weight }) => {
  if (parts.every((p) => typeof p === "string")) {
    return (
      <Text size={size} color={color} weight={weight}>
        {parts.join("")}
      </Text>
    );
  }
  return (
    <Inline space="space.050" alignBlock="center" shouldWrap>
      {parts.map((p, i) =>
        typeof p === "string" ? (
          <Text key={i} size={size} color={color} weight={weight}>
            {p.trim()}
          </Text>
        ) : (
          <User key={i} accountId={p.user} />
        ),
      )}
    </Inline>
  );
};
