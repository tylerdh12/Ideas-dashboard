import Link from "next/link";

export default function Forbidden() {
  return (
    <div className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <h1 className="text-lg font-semibold">You don&apos;t have access to that page</h1>
        <p className="mt-1 text-muted-foreground">Ask an admin if you need a higher role.</p>
        <Link href="/" className="mt-4 inline-block text-primary underline">Back to overview</Link>
      </div>
    </div>
  );
}
