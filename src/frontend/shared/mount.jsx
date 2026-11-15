// ForgeReconciler boilerplate shared by every entry.
import React from "react";
import ForgeReconciler from "@forge/react";

export const mount = (App) =>
  ForgeReconciler.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
