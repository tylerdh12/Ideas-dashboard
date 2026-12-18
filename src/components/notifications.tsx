"use client";

import { useTransition } from "react";
import { markNotificationsRead } from "@/app/actions/workflow";
import { Button } from "@/components/ui";

export function MarkAllRead() {
  const [pending, start] = useTransition();
  return <Button disabled={pending} onClick={() => start(() => markNotificationsRead())}>Mark all read</Button>;
}
