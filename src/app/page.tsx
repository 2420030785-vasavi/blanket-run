import { CommandCenter } from "@/components/CommandCenter";
import { getAppState } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialState = await getAppState();
  return <CommandCenter initialState={initialState} />;
}
