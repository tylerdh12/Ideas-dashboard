import Link from "next/link";
import { Card, Empty, PageHeader } from "@/components/ui";
import { MarkAllRead } from "@/components/notifications";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { cn, dateTime } from "@/lib/format";

export const metadata = { title: "Notifications" };

/** Things that happened to me: assigned to a deal, removed from one, a deal I own was amended, and so on. */
export default async function Notifications() {
  const user = await requirePageRole("VIEWER");
  const items = await db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 200 });
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader title="Notifications" description={unread ? `${unread} unread` : "You're all caught up."}
        actions={unread && !user.viewingAsBy ? <MarkAllRead /> : undefined} />
      {items.length ? (
        <Card>
          <ul className="divide-y divide-border">
            {items.map((n) => {
              const body = (
                <>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-primary")} aria-hidden />
                  <span className={cn("flex-1", !n.readAt && "font-medium")}>{n.text}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{dateTime(n.createdAt)}</span>
                </>
              );
              return (
                <li key={n.id}>
                  {n.href ? <Link href={n.href} className="flex gap-3 px-5 py-2.5 hover:bg-muted">{body}</Link> : <div className="flex gap-3 px-5 py-2.5">{body}</div>}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : <Card><Empty title="Nothing yet">{"You'll see a note here when you're added to a deal, removed from one, or a deal you own changes."}</Empty></Card>}
    </>
  );
}
