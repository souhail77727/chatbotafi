const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export const SESSION_KEY = "afi_session";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token ?? null;
  } catch {
    return null;
  }
}

/** Turn backend (NestJS) error bodies into a readable French message. */
async function readError(response: Response): Promise<string> {
  const fallback: Record<number, string> = {
    401: "Votre session a expiré. Veuillez vous reconnecter.",
    403: "Vous n'avez pas les droits nécessaires pour cette action.",
    404: "Élément introuvable.",
    413: "Le fichier est trop volumineux (25 Mo maximum).",
    503: "Service momentanément indisponible. Veuillez réessayer.",
  };
  try {
    const body = await response.json();
    const message = Array.isArray(body?.message) ? body.message.join(" ") : body?.message;
    if (message && response.status < 500) return message;
    if (message && response.status === 503) return message;
  } catch {
    // not JSON
  }
  return fallback[response.status] || "Une erreur inattendue est survenue. Veuillez réessayer.";
}

export async function apiRequest<T = unknown>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const token = getToken();

  let response: Response;
  try {
    response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(
      "Impossible de joindre le serveur de l'assistant. Vérifiez que le backend est démarré.",
      0,
    );
  }

  if (!response.ok) {
    const message = await readError(response);
    if (response.status === 401 && typeof window !== "undefined" && !endpoint.startsWith("/auth/login")) {
      localStorage.removeItem(SESSION_KEY);
      window.dispatchEvent(new Event("afi:logout"));
    }
    throw new ApiError(message, response.status);
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Une erreur inattendue est survenue.";
}
