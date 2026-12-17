import { LoginForm } from "@/components/login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-sm space-y-6 py-20">
      <div className="text-center">
        <span className="mx-auto grid h-10 w-10 place-items-center rounded-lg bg-emerald-600 text-sm font-semibold text-white">
          MR
        </span>
        <h1 className="mt-3 text-2xl font-semibold">MR Bot Admin</h1>
        <p className="mt-1 text-sm text-slate-500">Sign in to continue</p>
      </div>
      <LoginForm next={sp.next ?? "/"} />
    </div>
  );
}
