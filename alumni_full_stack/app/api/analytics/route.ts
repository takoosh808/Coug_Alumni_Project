import { connection } from "next/server";
import { apiError, requireUser } from "@/lib/auth";
import { loadAnalytics } from "@/lib/analytics-query";

export async function GET(request: Request) {
  await connection();
  try {
    await requireUser(["admin", "super_admin", "user"]);
    return Response.json(
      await loadAnalytics(new URL(request.url).searchParams),
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
