import LoginForm from "@/components/forms/LoginForm";
import AfiLogo from "@/components/brand/AfiLogo";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col bg-afi-mist/50">
      <div className="afi-strip" />
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-xl border bg-card p-8 shadow-sm">
          <div className="mb-6">
            <AfiLogo height={72} />
          </div>
          <h1 className="text-2xl font-bold text-afi-deep">Assistant Marchés Publics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Espace interne réservé aux agents habilités de l&apos;Agence Foncière Industrielle.
          </p>
          <div className="mt-6">
            <LoginForm />
          </div>
          <p className="mt-6 border-t pt-4 text-xs leading-5 text-muted-foreground">
            Assistant d&apos;information : les réponses ne remplacent pas un document officiel de l&apos;AFI ni la
            décision des structures habilitées.
          </p>
        </div>
      </div>
    </main>
  );
}
