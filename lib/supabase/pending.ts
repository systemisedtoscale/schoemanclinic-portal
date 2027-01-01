import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { AppointmentFormat } from "@/lib/booking/formats";
import type { DocumentKind } from "@/lib/documents/constants";
import type { Database, Json } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

/*
 * Tables, columns and functions from migrations newer than lib/database.types.ts
 * (20261208120000_post_consult_tracker.sql, 20261209120000_letters_to_gps.sql and
 * 20261210120000_document_signatures.sql, 20261212120000_cloudrx.sql and
 * 20261213120000_ghl_import_automatic.sql, 20261214120000_clinic_intelligence.sql and
 * 20261215120000_record_review.sql, 20261216120000_daily_intelligence.sql and
 * 20261216130000_team_messages_finish.sql, 20261230120100_onboarding_forms_v2.sql, 20261231120000_admin_pipeline.sql, 20270102120000_specialist_tests.sql, 20270103120100_garmin_connections.sql, 20270105120000_appointment_formats.sql, 20270108120000_staff_two_factor.sql, 20270108130000_before_visits_and_staff_activity.sql, 20270109120000_inbox_junk_handler_social.sql, 20270110120000_supplement_list.sql, 20270112120000_contact_speciality.sql, 20270113120000_referral_letters.sql, 20270115120000_video_link_delivery.sql,
 * 20270120120000_appointment_changes.sql, 20270121120000_waiting_list.sql, 20270122120000_follow_up_reminders.sql, 20270124120000_email_direction.sql, 20270125120000_check_ins_and_referrers.sql,
 * 20270126120000_tdl_orders.sql, 20270127120000_library_sections_and_approval.sql, 20270128115900_named_research_consent.sql, 20270128120000_research_choice_and_referral_prompts.sql), typed here until
 * the types are next generated with `pnpm db:types`. Then delete this file and use createClient()
 * from lib/supabase/server.ts directly. It is the same session client: row-level security applies.
 */
type Pub = Database["public"];
type WearableProvider = "oura" | "whoop" | "garmin";
type Tables = Pub["Tables"];

type ActionRow = {
  id: string;
  appointment_id: string;
  patient_id: string;
  kind: string;
  status: string;
  note: string;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
};
type DeliveryRow = {
  id: string;
  letter_id: string;
  patient_id: string;
  recipient: string;
  recipient_name: string | null;
  recipient_email: string;
  sent_by: string;
  created_at: string;
  sent_at: string | null;
  failed_at: string | null;
};
type SignatureRow = {
  id: string;
  document_id: string;
  patient_id: string;
  requested_by: string;
  requested_at: string;
  document_sha256: string;
  signed_at: string | null;
  signed_by: string | null;
  signer_name: string | null;
  signer_role: string | null;
  certificate_document_id: string | null;
  withdrawn_at: string | null;
};
type CloudRxOrderRow = {
  id: string;
  repeat_request_id: string;
  patient_id: string;
  clinic_order_id: string;
  cloudrx_order_id: number | null;
  status: string;
  items: unknown;
  courier_code: string;
  payment_type: string;
  tracking_id: string | null;
  dispatched_at: string | null;
  last_error: string | null;
  cancel_reason: string | null;
  sent_by: string;
  sent_at: string;
  last_checked_at: string | null;
  cancelled_at: string | null;
};
type LibraryRow = {
  id: string;
  title: string;
  kind: string;
  body: string;
  tags: string[];
  source: string | null;
  use_for_ai: boolean;
  version_no: number;
  added_by: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
type LibraryText = { title: string; kind: string; body: string; tags: string[]; source: string | null; use_for_ai: boolean };
type LibraryVersionRow = LibraryText & {
  id: string;
  document_id: string | null;
  version_no: number | null;
  based_on: number | null;
  status: string;
  added_by: string;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
type PaperText = { title: string; authors: string | null; year: number | null; journal: string | null; topic: string | null; link: string | null };
type SupplementWrite = { name: string; brand: string | null; purpose: string | null; supplier: string; link: string; discount_code: string | null; staff_note: string | null };
type SupplementRow = SupplementWrite & { id: string; created_by: string | null; created_at: string; updated_at: string; archived_at: string | null };
type EnvironmentDay = {
  day: string;
  pm2_5: number | null;
  pm10: number | null;
  no2: number | null;
  ozone: number | null;
  grass_pollen: number | null;
  birch_pollen: number | null;
  uv_max: number | null;
  temp_max: number | null;
  temp_min: number | null;
  outcode: string;
};
type GpColumns = { gp_practice: string | null; gp_address: string | null; gp_email: string | null; gp_letters_consent: boolean };

/** Team messages, finished (20261216130000_team_messages_finish.sql). */
type ChatTables = {
  chat_pins: {
    Row: { id: string; message_id: string; channel_id: string; pinned_by: string; pinned_at: string; unpinned_at: string | null; unpinned_by: string | null };
    Insert: never;
    Update: never;
    Relationships: [];
  };
  chat_saved_messages: { Row: { user_id: string; message_id: string; saved_at: string; removed_at: string | null }; Insert: never; Update: never; Relationships: [] };
  chat_mutes: { Row: { channel_id: string; user_id: string; muted: boolean; updated_at: string }; Insert: never; Update: never; Relationships: [] };
};
// 20270115120000_video_link_delivery.sql: joining links made after the booking. Server only.
type VideoLinkFunctions = {
  video_links_waiting: { Args: { _clinician_user: string | null; _limit: number }; Returns: { appointment_id: string; clinician_user: string; connected: boolean; has_link: boolean; total: number }[] };
  save_video_link: { Args: { _appointment: string; _clinician: string; _starts_at: string; _event: string; _link: string | null }; Returns: boolean };
  claim_video_link: { Args: { _appointment: string; _clinician: string; _starts_at: string; _link: string }; Returns: boolean };
  mark_video_link_sent: { Args: { _appointment: string; _link: string }; Returns: undefined };
  clear_calendar_event: { Args: { _appointment: string; _event: string }; Returns: undefined };
};
type ChatFunctions = {
  my_chat_conversations: {
    Args: Record<PropertyKey, never>;
    Returns: {
      channel_id: string;
      kind: string;
      name: string | null;
      topic: string | null;
      is_private: boolean;
      people: string | null;
      unread: number;
      last_message_at: string | null;
      muted: boolean;
    }[];
  };
  toggle_chat_pin: { Args: { _message: string }; Returns: boolean };
  toggle_chat_saved: { Args: { _message: string }; Returns: boolean };
  set_chat_muted: { Args: { _channel: string; _muted: boolean }; Returns: undefined };
  mark_all_chat_read: { Args: Record<PropertyKey, never>; Returns: undefined };
  remove_chat_member: { Args: { _channel: string; _user: string }; Returns: undefined };
  rename_chat_channel: { Args: { _channel: string; _name: string }; Returns: undefined };
  chat_mentions_to_email: {
    Args: Record<PropertyKey, never>;
    Returns: { user_id: string; email: string; full_name: string; mentions: number; conversations: string[]; through: string }[];
  };
  record_chat_mention_email: { Args: { _user: string; _through: string }; Returns: undefined };
};

/** The admin lists (20270120120000_appointment_changes.sql, 20270121120000_waiting_list.sql, 20270122120000_follow_up_reminders.sql). */
type WaitingDetails = {
  clinician_id: string | null;
  format: AppointmentFormat | null;
  wants: string;
  priority: string;
  duration_min: number | null;
  comment: string | null;
};
type WaitingProgress = {
  contacted_on: string | null;
  offered_starts_at: string | null;
  offered_clinician_id: string | null;
  response: string | null;
  closed_at: string | null;
  closed_reason: string | null;
};
type ChangeOfficeColumns = { reason: string | null; contacted_on: string | null; comment: string | null; archived_at: string | null };
type AdminListTables = {
  waiting_list: {
    Row: WaitingDetails & WaitingProgress & { id: string; patient_id: string; appointment_id: string | null; added_by: string; created_at: string; updated_at: string };
    Insert: WaitingDetails & { patient_id: string; appointment_id: string | null };
    Update: Partial<WaitingDetails & WaitingProgress>;
    Relationships: [];
  };
  appointment_changes: {
    Row: ChangeOfficeColumns & {
      id: string;
      appointment_id: string;
      patient_id: string;
      kind: string;
      from_starts_at: string;
      from_clinician_id: string | null;
      to_starts_at: string | null;
      to_clinician_id: string | null;
      changed_by: string | null;
      changed_at: string;
      updated_at: string;
    };
    Insert: never;
    Update: Partial<ChangeOfficeColumns>;
    Relationships: [];
  };
};
/** Scheduled check-ins and who referred a patient (20270125120000_check_ins_and_referrers.sql, 20270127120000_library_sections_and_approval.sql). */
type CheckInTables = {
  patient_check_ins: {
    Row: {
      id: string; patient_id: string; written_by: string; body: string; send_on: string; created_at: string;
      cancelled_at: string | null; claimed_at: string | null; finished_at: string | null; sent: boolean | null;
    };
    Insert: { patient_id: string; body: string; send_on: string };
    Update: { cancelled_at: string };
    Relationships: [];
  };
  patient_referrers: {
    Row: { id: string; patient_id: string; referred_by_patient_id: string | null; source: string | null; created_at: string; updated_at: string };
    Insert: { patient_id: string; referred_by_patient_id: string | null; source: string | null };
    Update: { referred_by_patient_id: string | null; source: string | null };
    Relationships: [];
  };
};
type ResearchAndReferralTables = {
  consents: Omit<Tables["consents"], "Row"> & {
    Row: Omit<Tables["consents"]["Row"], "consent_type"> & {
      consent_type: Pub["Enums"]["consent_type"] | "environment" | "research_named";
      recorded_by: string | null;
      in_person: boolean;
    };
  };
  referral_prompts: {
    Row: { id: string; patient_id: string; note_id: string; speciality: string; letter_id: string | null; created_at: string; dismissed_at: string | null };
    Insert: never;
    Update: { letter_id?: string; dismissed_at?: string };
    Relationships: [
      { foreignKeyName: "referral_prompts_note_id_fkey"; columns: ["note_id"]; isOneToOne: false; referencedRelation: "clinical_notes"; referencedColumns: ["id"] },
      { foreignKeyName: "referral_prompts_letter_id_fkey"; columns: ["letter_id"]; isOneToOne: false; referencedRelation: "letters"; referencedColumns: ["id"] },
    ];
  };
};
type ResearchAndReferralFunctions = {
  set_research_choice: { Args: { _patient: string; _choice: string; _version: string; _in_person: boolean }; Returns: undefined };
  save_referral_prompts: { Args: { _recording: string; _specialities: string[] }; Returns: number };
};
type CheckInFunctions = {
  claim_check_ins: { Args: { _limit: number }; Returns: { id: string; patient_id: string; written_by: string; body: string }[] };
  finish_check_in: { Args: { _check_in: string; _sent: boolean }; Returns: undefined };
};
type AdminListFunctions = {
  cancel_appointment: { Args: { _appointment: string; _reason?: string | null }; Returns: undefined };
  appointment_change_list: {
    Args: Record<PropertyKey, never>;
    Returns: (ChangeOfficeColumns & {
      id: string;
      appointment_id: string;
      patient_id: string;
      patient_name: string;
      kind: string;
      appointment_type: string;
      duration_min: number;
      format: AppointmentFormat | null;
      from_starts_at: string;
      from_clinician_id: string | null;
      to_starts_at: string | null;
      to_clinician_id: string | null;
      changed_at: string;
      changed_by_name: string | null;
      next_starts_at: string | null;
      next_type: string | null;
    })[];
  };
  open_waiting_list: {
    Args: Record<PropertyKey, never>;
    Returns: (WaitingDetails & Omit<WaitingProgress, "closed_at" | "closed_reason"> & {
      id: string;
      patient_id: string;
      patient_name: string;
      appointment_id: string | null;
      current_status: Pub["Enums"]["appt_status"] | null;
      current_starts_at: string | null;
      current_type: string | null;
      current_clinician_id: string | null;
      current_format: AppointmentFormat | null;
      bloods_in: boolean | null;
      created_at: string;
    })[];
  };
  follow_up_reminder_list: {
    Args: Record<PropertyKey, never>;
    Returns: {
      appointment_id: string;
      patient_id: string;
      patient_name: string;
      last_seen_at: string;
      last_type: string;
      clinician_id: string | null;
      due_on: string | null;
      owner_id: string | null;
      first_reminder_on: string | null;
      second_reminder_on: string | null;
      outcome: string | null;
      comment: string | null;
      next_starts_at: string | null;
    }[];
  };
  set_follow_up_reminder: {
    Args: { _appointment: string; _owner: string | null; _first: string | null; _second: string | null; _outcome: string | null; _comment: string | null };
    Returns: undefined;
  };
  log_admin_lists_view: { Args: Record<PropertyKey, never>; Returns: undefined };
};

/** A paid blood test order as TDL needs it (20270126120000_tdl_orders.sql). */
type TdlRequest = {
  barcode: string; clinic_ref: string; surname: string; forename: string; date_of_birth: string; sex: string | null; panel_code: string;
  panel_name: string; tubes: string | null; fasting: boolean; sample_date: string | null; clinical_notes: string | null; ordered_by: string; ordered_at: string;
};

export type PendingDatabase = Omit<Database, "public"> & {
  public: Omit<Pub, "Tables" | "Functions"> & {
    Tables: Omit<Tables, "consents" | "lab_panels" | "letters" | "patient_profiles" | "documents" | "appointments" | "appointment_types" | "clinical_notes" | "patient_registrations"> & ChatTables & AdminListTables & CheckInTables & ResearchAndReferralTables & {
      lab_panels: {
        Row: Tables["lab_panels"]["Row"] & { send_to_tdl: boolean };
        Insert: Tables["lab_panels"]["Insert"] & { send_to_tdl?: boolean };
        Update: Tables["lab_panels"]["Update"] & { send_to_tdl?: boolean };
        Relationships: Tables["lab_panels"]["Relationships"];
      };
      tdl_order_messages: {
        Row: {
          lab_order_id: string; patient_id: string; status: "sending" | "sent" | "failed"; reason: "name" | "details" | "notes" | "upload" | null;
          attempts: number; claimed_at: string; sent_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patient_registrations: {
        Row: Omit<Tables["patient_registrations"]["Row"], "already_tried"> & {
          already_tried: string | null;
          preferred_name: string | null;
          gp_sharing: string | null;
          other_specialists: string | null;
          heard_about: string | null;
          referred_by: string | null;
          card_agreed: boolean;
          signature_png: string | null;
          signed_name: string | null;
          signed_on: string | null;
        };
        Insert: Tables["patient_registrations"]["Insert"];
        Update: Tables["patient_registrations"]["Update"];
        Relationships: Tables["patient_registrations"]["Relationships"];
      };
      clinical_notes: {
        Row: Tables["clinical_notes"]["Row"] & { sections: Json | null };
        Insert: Tables["clinical_notes"]["Insert"] & { sections?: Json | null };
        Update: Tables["clinical_notes"]["Update"] & { sections?: Json | null };
        Relationships: Tables["clinical_notes"]["Relationships"];
      };
      appointments: {
        Row: Tables["appointments"]["Row"] & { video_link: string | null; format: AppointmentFormat | null; subtype: string | null };
        Insert: Tables["appointments"]["Insert"];
        Update: Tables["appointments"]["Update"];
        Relationships: Tables["appointments"]["Relationships"];
      };
      appointment_types: {
        Row: Tables["appointment_types"]["Row"] & { formats: AppointmentFormat[]; subtypes: string[] };
        Insert: Tables["appointment_types"]["Insert"] & { formats?: AppointmentFormat[]; subtypes?: string[] };
        Update: Tables["appointment_types"]["Update"] & { formats?: AppointmentFormat[]; subtypes?: string[] };
        Relationships: Tables["appointment_types"]["Relationships"];
      };
      documents: {
        Row: Omit<Tables["documents"]["Row"], "kind"> & { kind: DocumentKind; report_type: string | null };
        Insert: Omit<Tables["documents"]["Insert"], "kind"> & { kind: DocumentKind; report_type?: string | null };
        Update: Omit<Tables["documents"]["Update"], "kind"> & { kind?: DocumentKind };
        Relationships: Tables["documents"]["Relationships"];
      };
      letters: {
        Row: Tables["letters"]["Row"] & { appointment_id: string | null; supplement_ids: string[]; supplement_links: Json; kind: string; contact_id: string | null; patient_details: string | null };
        Insert: Tables["letters"]["Insert"] & { appointment_id?: string | null; kind?: string };
        Update: Tables["letters"]["Update"] & { supplement_ids?: string[]; contact_id?: string | null };
        Relationships: Tables["letters"]["Relationships"];
      };
      patient_profiles: {
        Row: Tables["patient_profiles"]["Row"] & GpColumns;
        Insert: Tables["patient_profiles"]["Insert"];
        Update: Tables["patient_profiles"]["Update"] & Partial<GpColumns>;
        Relationships: Tables["patient_profiles"]["Relationships"];
      };
      appointment_actions: { Row: ActionRow; Insert: never; Update: never; Relationships: [] };
      contacts: {
        Row: {
          id: string;
          kind: string;
          name: string;
          speciality: string | null;
          organisation: string | null;
          email: string | null;
          phone: string | null;
          address: string | null;
          notes: string | null;
          ghl_contact_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          archived_at: string | null;
        };
        Insert: { kind: string; name: string; speciality?: string | null; organisation?: string | null; email?: string | null; phone?: string | null; address?: string | null; notes?: string | null; created_by: string };
        Update: { kind?: string; name?: string; speciality?: string | null; organisation?: string | null; email?: string | null; phone?: string | null; address?: string | null; notes?: string | null; archived_at?: string | null };
        Relationships: [];
      };
      contact_sends: {
        Row: {
          id: string;
          patient_id: string;
          contact_id: string;
          letter_id: string | null;
          document_id: string | null;
          recipient_name: string;
          recipient_email: string;
          sent_by: string;
          created_at: string;
          sent_at: string | null;
          failed_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      specialist_tests: {
        Row: {
          id: string;
          patient_id: string;
          provider: string;
          provider_name: string | null;
          category: string;
          test_name: string;
          status: string;
          ordered_on: string;
          kit_sent_at: string | null;
          sample_sent_at: string | null;
          results_at: string | null;
          reviewed_at: string | null;
          report_document_id: string | null;
          notes: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
          archived_at: string | null;
        };
        Insert: { patient_id: string; provider: string; provider_name?: string | null; category: string; test_name: string; ordered_on?: string; notes?: string | null; created_by: string };
        Update: { status?: string; test_name?: string; notes?: string | null; report_document_id?: string | null; archived_at?: string | null };
        Relationships: [];
      };
      patient_charges: {
        Row: {
          id: string;
          patient_id: string;
          appointment_id: string | null;
          stripe_price_id: string;
          description: string;
          amount_pence: number;
          status: string;
          checkout_session_id: string | null;
          checkout_url: string | null;
          expires_at: string | null;
          payment_intent: string | null;
          created_by: string;
          created_at: string;
          sent_at: string | null;
          paid_at: string | null;
          cancelled_at: string | null;
          payment_link_id: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      lab_feed_messages: {
        Row: {
          id: string;
          provider: string;
          message_id: string;
          order_number: string;
          lab_number: string | null;
          lab_order_id: string | null;
          patient_id: string | null;
          lab_report_id: string | null;
          sample_date: string | null;
          lab_surname: string | null;
          lab_forename: string | null;
          lab_dob: string | null;
          tests: Json;
          status: string;
          handled_by: string | null;
          reject_reason: string | null;
          hold_reason: string | null;
          received_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      marker_lab_codes: {
        Row: { provider: string; code: string; marker_id: string; created_by: string | null; created_at: string };
        Insert: { provider: string; code: string; marker_id: string; created_by: string };
        Update: never;
        Relationships: [];
      };
      push_subscriptions: {
        Row: { id: string; user_id: string; endpoint: string; created_at: string; last_sent_at: string | null };
        Insert: { endpoint: string };
        Update: { last_sent_at?: string | null };
        Relationships: [];
      };
      suppliers: {
        Row: { id: string; name: string; kind: string; active: boolean; created_at: string };
        Insert: { name: string; kind: string; active?: boolean };
        Update: { name?: string; kind?: string; active?: boolean };
        Relationships: [];
      };
      supply_orders: {
        Row: {
          id: string;
          patient_id: string;
          supplier: string;
          kind: string;
          items: string;
          sent_on: string;
          status: string;
          tracking: string | null;
          note: string | null;
          repeat_request_id: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
          archived_at: string | null;
        };
        Insert: {
          patient_id: string;
          supplier: string;
          kind: string;
          items: string;
          sent_on?: string;
          status?: string;
          tracking?: string | null;
          note?: string | null;
          repeat_request_id?: string | null;
        };
        Update: { status?: string; tracking?: string | null; note?: string | null; archived_at?: string | null };
        Relationships: [];
      };
      supplements: { Row: SupplementRow; Insert: SupplementWrite; Update: Partial<SupplementWrite> & { archived_at?: string | null }; Relationships: [] };
      conversation_states: {
        Row: {
          id: string;
          ghl_contact_id: string;
          junked_at: string | null;
          junked_by: string | null;
          handled_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      letter_deliveries: { Row: DeliveryRow; Insert: never; Update: never; Relationships: [] };
      document_signatures: { Row: SignatureRow; Insert: never; Update: never; Relationships: [] };
      cloudrx_orders: { Row: CloudRxOrderRow; Insert: never; Update: never; Relationships: [] };
      environment_areas: { Row: { id: string; outcode: string; latitude: number; longitude: number; created_at: string }; Insert: never; Update: never; Relationships: [] };
      environment_readings: {
        Row: { id: string; area_id: string; day: string; pm2_5: number | null; pm10: number | null; no2: number | null; ozone: number | null; grass_pollen: number | null; birch_pollen: number | null; uv_max: number | null; temp_max: number | null; temp_min: number | null; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      library_documents: { Row: LibraryRow; Insert: never; Update: { archived_at: string }; Relationships: [] };
      library_versions: {
        Row: LibraryVersionRow;
        Insert: LibraryText & { document_id: string | null; based_on: number | null; status: string };
        Update: Partial<LibraryText> & { status?: string; archived_at?: string };
        Relationships: [];
      };
      library_papers: {
        Row: PaperText & { id: string; added_by: string; created_at: string; updated_at: string; archived_at: string | null };
        Insert: PaperText;
        Update: Partial<PaperText> & { archived_at?: string };
        Relationships: [];
      };
      contact_message_reads: { Row: { user_id: string; ghl_contact_id: string; read_at: string }; Insert: never; Update: never; Relationships: [] };
      record_reviews: {
        Row: { id: string; patient_id: string; requested_by: string | null; source: string; model: string; items: Json; created_at: string; archived_at: string | null };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      record_flags: {
        Row: {
          id: string; patient_id: string; marker_id: string | null; rule: string; review_id: string | null; text: string; status: string;
          status_by: string | null; status_at: string | null; first_seen_at: string; last_seen_at: string; cleared_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      note_digests: { Row: { id: string; week_start: string; notes_read: number; items: Json; model: string; created_at: string }; Insert: never; Update: never; Relationships: [] };
      research_snapshots: {
        Row: { id: string; taken_on: string; medicine: string; marker_id: string; timepoint: string; patients: number; average_value: number; average_change: number | null; unit: string | null };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      record_review_feedback: {
        Row: { id: string; review_id: string; item_no: number; verdict: string; staff_id: string; created_at: string; updated_at: string };
        Insert: { review_id: string; item_no: number; verdict: string; staff_id: string };
        Update: { verdict?: string };
        Relationships: [];
      };
    };
    Functions: Omit<Pub["Functions"], "cancel_appointment" | "book_appointment" | "book_online" | "my_chat_conversations" | "upsert_wearable_readings" | "save_wearable_connection" | "disconnect_wearable"> & ChatFunctions & VideoLinkFunctions & AdminListFunctions & CheckInFunctions & ResearchAndReferralFunctions & {
      book_appointment: { Args: { _patient: string; _staff: string; _type: string; _starts_at: string; _location?: string | null; _format?: AppointmentFormat | null; _subtype?: string | null }; Returns: string };
      book_online: {
        Args: { _type: string; _staff: string; _starts_at: string; _location: string | null; _first_name: string; _last_name: string; _date_of_birth: string; _email: string; _phone: string; _format?: AppointmentFormat | null; _subtype?: string | null };
        Returns: { appointment_id: string; patient_id: string }[];
      };
      // 20270103120000_garmin_provider.sql adds "garmin" to wearable_provider.
      upsert_wearable_readings: { Args: { _patient: string; _provider: WearableProvider; _rows: Json }; Returns: number };
      save_wearable_connection: {
        Args: { _access_encrypted: string; _by: string; _expires_at: string; _patient: string; _provider: WearableProvider; _refresh_encrypted: string; _scope: string };
        Returns: string;
      };
      disconnect_wearable: { Args: { _patient: string; _provider: WearableProvider }; Returns: undefined };
      set_wearable_external_user: { Args: { _connection: string; _external: string }; Returns: undefined };
      wearable_link_for_external: { Args: { _provider: WearableProvider; _external: string }; Returns: { connection_id: string; patient_id: string }[] };
      drop_wearable_for_external: { Args: { _provider: WearableProvider; _external: string }; Returns: number };
      remove_wearable_connection: { Args: { _connection: string }; Returns: undefined };
      lab_feed_failures_among: { Args: { _hashes: string[] }; Returns: { name_hash: string; last_failed_at: string }[] };
      note_lab_feed_failure: { Args: { _hash: string }; Returns: boolean };
      mark_lab_feed_failures_announced: { Args: { _hashes: string[] }; Returns: undefined };
      clear_lab_feed_failure: { Args: { _hash: string }; Returns: undefined };
      report_feed_warnings: { Args: { _report: string }; Returns: { warning: string; checked: boolean }[] };
      confirm_feed_report: { Args: { _report: string }; Returns: undefined };
      receive_lab_feed: {
        Args: {
          _provider: string;
          _message_id: string;
          _order_number: string;
          _lab_number: string;
          _surname: string;
          _forename: string;
          _dob: string;
          _sample_date: string;
          _tests: Json;
          _hold: string;
        };
        Returns: { message_id: string; status: string; is_new: boolean }[];
      };
      save_ghl_contact: { Args: { _ghl_id: string; _kind: string; _name: string; _organisation: string; _email: string; _phone: string }; Returns: undefined };
      set_contact_ghl_id: { Args: { _contact: string; _ghl_id: string }; Returns: undefined };
      start_contact_send: {
        Args: { _contact: string; _letter: string | null; _document: string | null };
        Returns: { send_id: string; recipient_email: string; recipient_name: string; storage_path: string | null; patient_id: string }[];
      };
      finish_contact_send: { Args: { _send: string; _sent: boolean }; Returns: undefined };
      create_patient_charge: { Args: { _patient: string; _appointment: string | null; _price: string; _description: string; _amount: number }; Returns: string };
      attach_charge_checkout: { Args: { _charge: string; _session: string; _url: string; _expires: string }; Returns: undefined };
      cancel_patient_charge: { Args: { _charge: string }; Returns: undefined };
      log_product_change: { Args: { _action: string; _product: string; _metadata: Json }; Returns: undefined };
      attach_charge_link: { Args: { _charge: string; _link: string; _url: string }; Returns: undefined };
      my_questionnaire: {
        Args: { _patient?: string };
        Returns: { patient_id: string; needed: boolean; first_name: string; last_name: string; date_of_birth: string; sex: string | null; may_complete: boolean; is_own: boolean }[];
      };
      submit_questionnaire: { Args: { _d: Json }; Returns: string };
      pipeline_invite_exclusions: { Args: Record<string, never>; Returns: { patient_id: string; reason: string }[] };
      log_admin_pipeline: { Args: { _action: string; _patients?: string[] }; Returns: undefined };
      staff_two_factor_required: { Args: Record<string, never>; Returns: boolean };
      record_two_factor_reset: { Args: { _user: string }; Returns: undefined };
      before_visit_checks: {
        Args: Record<string, never>;
        Returns: {
          appointment_id: string; patient_id: string; patient_name: string; starts_at: string; appointment_type: string | null;
          consent_missing: boolean; identity_unchecked: boolean; bloods_missing: boolean; results_waiting: number; unpaid: number;
        }[];
      };
      staff_activity: {
        Args: Record<string, never>;
        Returns: {
          staff_id: string; full_name: string; clinical_role: Pub["Enums"]["staff_role"]; last_sign_in_at: string | null;
          last_action_at: string | null; actions_today: number; actions_week: number;
        }[];
      };
      admin_pipeline: {
        Args: Record<string, never>;
        Returns: {
          patient_id: string;
          patient_name: string;
          date_of_birth: string;
          ghl_contact_id: string | null;
          stage: string;
          next_appointment_at: string | null;
          next_appointment_type: string | null;
          last_seen_at: string | null;
          follow_up_in: string | null;
          follow_up_due_on: string | null;
        }[];
      };
      mark_charge_link_paid: { Args: { _charge: string; _link: string; _payment_intent: string; _amount: number }; Returns: boolean };
      mark_patient_charge_paid: { Args: { _charge: string; _session: string; _payment_intent: string; _amount: number }; Returns: boolean };
      match_lab_feed: { Args: { _message: string; _patient: string }; Returns: string };
      reject_lab_feed: { Args: { _message: string; _reason: string }; Returns: undefined };
      set_appointment_action: { Args: { _appointment: string; _kind: string; _status: string; _note: string }; Returns: undefined };
      log_letter_draft: { Args: { _letter: string; _model: string }; Returns: undefined };
      save_record_review: { Args: { _patient: string; _model: string; _items: Json }; Returns: string };
      set_record_flag_status: { Args: { _flag: string; _status: string }; Returns: undefined };
      log_results_export: { Args: { _patient: string; _reports: string[] }; Returns: undefined };
      log_admin_overview_view: { Args: Record<string, never>; Returns: undefined };
      ghl_admin_summary: { Args: { _patient: string }; Returns: Json };
      save_ghl_admin_note: { Args: { _patient: string; _contact: string; _note: string }; Returns: undefined };
      environment_alert_recipients: { Args: { _outcode: string }; Returns: { user_id: string }[] };
      chat_push_recipients: { Args: { _channel: string; _sender: string }; Returns: string[] };
      text_names_patient: { Args: { _text: string }; Returns: boolean };
      set_appointment_video_link: { Args: { _appointment: string; _link: string | null }; Returns: undefined };
      save_rule_flags: { Args: { _patient: string; _flags: Json }; Returns: undefined };
      save_overnight_review: { Args: { _patient: string; _model: string; _items: Json }; Returns: string };
      save_note_digest: { Args: { _week: string; _notes: number; _model: string; _items: Json }; Returns: undefined };
      take_research_snapshot: { Args: Record<string, never>; Returns: number };
      review_feedback_summary: { Args: Record<string, never>; Returns: { kind: string; useful: number; not_relevant: number }[] };
      research_first_seen: { Args: Record<string, never>; Returns: { medicine: string; marker_id: string; first_on: string; patients: number }[] };
      intelligence_since: { Args: { _job: string }; Returns: string };
      intelligence_done: { Args: { _job: string; _until: string }; Returns: undefined };
      patients_with_news: { Args: { _since: string; _until: string }; Returns: { patient_id: string; latest_at: string }[] };
      save_ai_batch: { Args: { _batch: string; _kind: string; _model: string; _week: string | null; _notes: number | null; _context: Json }; Returns: undefined };
      open_ai_batches: {
        Args: Record<string, never>;
        Returns: { batch_id: string; kind: string; model: string; week_start: string | null; notes_read: number | null; context: Json; created_at: string }[];
      };
      close_ai_batch: { Args: { _batch: string }; Returns: undefined };
      start_letter_to_gp: { Args: { _letter: string }; Returns: { delivery_id: string; gp_email: string; gp_practice: string | null }[] };
      finish_letter_to_gp: { Args: { _delivery: string; _sent: boolean }; Returns: undefined };
      request_signature: { Args: { _document: string; _sha256: string }; Returns: string };
      sign_document: { Args: { _request: string; _name: string }; Returns: undefined };
      withdraw_signature: { Args: { _request: string }; Returns: undefined };
      file_signature_record: { Args: { _request: string; _path: string; _title: string }; Returns: string };
      can_send_to_cloudrx: { Args: { _request: string }; Returns: boolean };
      start_cloudrx_send: { Args: { _request: string; _by: string; _items: unknown; _courier: string; _payment: string }; Returns: { order_row_id: string; clinic_order_id: string }[] };
      finish_cloudrx_send: { Args: { _id: string; _order: number }; Returns: undefined };
      fail_cloudrx_send: { Args: { _id: string; _reason: string }; Returns: undefined };
      refresh_cloudrx_order: { Args: { _id: string; _status: string; _tracking: string; _dispatched: string | null; _cancel_reason: string }; Returns: undefined };
      cancel_cloudrx_order: { Args: { _id: string; _reason: string; _by: string }; Returns: undefined };
      list_team_members: { Args: Record<PropertyKey, never>; Returns: { profile_id: string; full_name: string; email: string; roles: string[]; suspended: boolean }[] };
      set_team_member_suspended: { Args: { _user: string; _suspended: boolean }; Returns: undefined };
      approve_library_version: { Args: { _version: string; _submitted_at: string; _live: number | null }; Returns: string };
      decline_library_version: { Args: { _version: string; _submitted_at: string; _reason: string }; Returns: undefined };
      library_waiting_count: { Args: Record<PropertyKey, never>; Returns: number };
      import_library_papers: { Args: { _papers: PaperText[] }; Returns: { added: number; updated: number }[] };
      search_library: {
        Args: { _term: string; _kinds: string[] | null };
        Returns: { id: string; title: string; kind: string; tags: string[]; use_for_ai: boolean; updated_at: string; snippet: string | null; part: number }[];
      };
      search_library_papers: { Args: { _term: string; _topic: string | null; _offset: number }; Returns: (PaperText & { id: string; total: number })[] };
      library_paper_topics: { Args: Record<PropertyKey, never>; Returns: { topic: string; papers: number }[] };
      log_ai_use: { Args: { _kind: string; _patient: string | null; _model: string }; Returns: undefined };
      panel_latest_marker: { Args: { _marker: string; _min: number | null; _max: number | null }; Returns: { patient_id: string; patient_name: string; clinic_ref: string; marker: string; value: number; unit: string | null; sampled_on: string }[] };
      panel_on_medicine: { Args: { _name: string }; Returns: { patient_id: string; patient_name: string; clinic_ref: string; medicine: string; dose: string | null; kind: string; started_on: string }[] };
      panel_with_diagnosis: { Args: { _label: string }; Returns: { patient_id: string; patient_name: string; clinic_ref: string; diagnosis: string; status: string; diagnosed_on: string | null }[] };
      research_outcomes: { Args: { _medicine: string; _marker: string }; Returns: { timepoint: string; patients: number; average_value: number | null; average_change: number | null; unit: string | null }[] };
      research_consent_count: { Args: Record<PropertyKey, never>; Returns: number };
      environment_outcodes: { Args: Record<PropertyKey, never>; Returns: { outcode: string }[] };
      save_environment_area: { Args: { _outcode: string; _latitude: number; _longitude: number }; Returns: string };
      save_environment_reading: { Args: { _area: string; _day: string; _values: Record<string, number | null> }; Returns: undefined };
      patient_environment: { Args: { _patient: string; _days: number }; Returns: EnvironmentDay[] };
      patient_conversations: {
        Args: { _junk: boolean };
        Returns: {
          patient_id: string; ghl_contact_id: string; patient_name: string; clinic_ref: string; last_at: string; last_channel: string;
          last_direction: string; preview: string; unread: number; handled_by_name: string | null;
        }[];
      };
      contact_conversations: {
        Args: { _junk: boolean };
        Returns: { ghl_contact_id: string; label: string; last_at: string; last_channel: string; last_direction: string; preview: string; unread: number; handled_by_name: string | null }[];
      };
      set_conversation_junk: { Args: { _contact: string; _junk: boolean }; Returns: undefined };
      set_conversation_handler: { Args: { _contact: string; _staff: string | null }; Returns: undefined };
      contact_unread_count: { Args: Record<PropertyKey, never>; Returns: number };
      mark_contact_messages_read: { Args: { _contact: string }; Returns: undefined };
      claim_emails_to_check: { Args: { _limit: number }; Returns: { contact: string; conversation: string; message_ids: string[] }[] };
      store_ghl_email_thread: { Args: { _contact: string; _thread: string; _emails: Json }; Returns: number };
      confirm_email_directions: { Args: { _messages: Json }; Returns: number };
      claim_ghl_import_run: { Args: { _gap_seconds: number }; Returns: boolean };
      ghl_import_progress_for_admin: { Args: Record<PropertyKey, never>; Returns: { cursor_ms: number | null; finished_at: string | null }[] };
      ghl_import_state: { Args: Record<PropertyKey, never>; Returns: { cursor_ms: number | null; finished_at: string | null }[] };
      save_ghl_import: { Args: { _cursor_ms: number | null; _finished: boolean }; Returns: undefined };
      tdl_request_form: { Args: { _order: string }; Returns: TdlRequest[] };
      claim_tdl_order: { Args: { _order: string }; Returns: TdlRequest[] };
      finish_tdl_order: { Args: { _order: string; _reason: string | null }; Returns: undefined };
      tdl_orders_to_send: { Args: Record<PropertyKey, never>; Returns: { lab_order_id: string }[] };
      settle_cloudrx_send: { Args: { _id: string; _order: number | null; _by: string }; Returns: undefined };
    };
  };
};

export async function pendingClient(): Promise<SupabaseClient<PendingDatabase>> {
  return (await createClient()) as unknown as SupabaseClient<PendingDatabase>;
}

/** The service-role client with the same pending types, for the few server steps that need it. */
export function pendingAdmin(client: SupabaseClient<Database>): SupabaseClient<PendingDatabase> {
  return client as unknown as SupabaseClient<PendingDatabase>;
}
