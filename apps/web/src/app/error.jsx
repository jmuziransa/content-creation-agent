"use client";
import { DefaultCatchBoundary } from "@/components/DefaultCatchBoundary";

export default function Error({ error }) {
  return <DefaultCatchBoundary error={error} />;
}
