import { PageHeader } from "@/components/ui";
import { ExtensionConnect } from "@/components/profile/extension-connect";
import { requirePageRole } from "@/lib/auth";

export const metadata = { title: "Connect the extension" };

export default async function Connect({ searchParams }: PageProps<"/extension/connect">) {
  await requirePageRole("EDITOR");
  const { id } = await searchParams;
  const extId = typeof id === "string" && /^[a-p]{32}$/.test(id) ? id : null;
  return (
    <>
      <PageHeader title="Connect the IDEAS extension" />
      <ExtensionConnect extId={extId} />
    </>
  );
}
