import { requirePage } from "@/lib/studio/access";
import { Shell } from "@/components/studio/Shell";
import { ProposalAgentDashboard } from "@/components/studio/proposals/proposal-agent-dashboard";
import { proposalReturnTo } from "@/lib/studio/safe-return";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ proposal?: string | string[] }> }) {
  const { proposal } = await searchParams;
  const actor = await requirePage({ module: "proposals", returnTo: proposalReturnTo(proposal) });
  return <Shell actor={actor}><ProposalAgentDashboard actorId={actor.id} agentName="Proposal generator" role={actor.role} /></Shell>;
}
