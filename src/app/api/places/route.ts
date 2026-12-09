import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/session";
import { searchPlaces } from "@/lib/home/places";

/** Type-ahead for the home picker. Signed-in riders only, so it cannot be used as an open proxy. */
export async function GET(req: NextRequest) {
  if (!(await currentUser())) return NextResponse.json({ places: [] }, { status: 401 });
  return NextResponse.json({ places: await searchPlaces(req.nextUrl.searchParams.get("q") ?? "") });
}
