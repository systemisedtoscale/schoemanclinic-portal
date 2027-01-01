import { RegistrationForm } from "@/components/registration/registration-form";
import { PageHeader } from "@/components/ui/page-header";
import type { MyRegistration } from "@/lib/data/registration";
import { isNamedResearchOn } from "@/lib/env";

/**
 * What a patient sees in place of the portal until they have completed the registration form. The rest of the
 * portal is not reachable while it is shown. Existing patients brought over from Semble see it too, on their first
 * sign-in, so everyone signs the December 2026 consent and terms (Dr Schoeman, 17 and 18 December 2026); their details
 * are filled in already.
 */
export function RegistrationGate({ me }: { me: MyRegistration }) {
  return (
    <>
      <PageHeader
        eyebrow="Welcome"
        title={me.isOwn ? "Your registration " : `Registration for ${me.firstName}: `}
        accent="form"
        description={
          me.isOwn
            ? "Sharing a little about yourself now means that, from your very first appointment, our full attention can be on you and what matters most to your health. If you are already a patient, we have updated our consent and terms of treatment, so we ask you to check the details we hold and sign once. It takes about five minutes, and you only do it once. A separate medical history questionnaire follows."
            : `Please complete this for ${me.firstName} ${me.lastName}. Telling us about them now means that, from the first appointment, our full attention can be on their health. If they are already a patient, we have updated our consent and terms of treatment, so we ask you to check the details we hold and sign once. It takes about five minutes, and you only do it once. A separate medical history questionnaire follows.`
        }
      />
      <RegistrationForm key={me.patientId} me={me} askResearch={isNamedResearchOn()} />
    </>
  );
}
