
-- Prevent direct role assignment through the user_roles table from bypassing
-- the approved application workflow. review_promoter_application updates the
-- application before inserting the promoter role in the same transaction.
CREATE OR REPLACE FUNCTION public.guard_platform_admin_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  target_user uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'admin'::public.app_role THEN
      RAISE EXCEPTION 'O administrador máximo da plataforma não pode ser removido por esta operação.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.role = 'admin'::public.app_role
     AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    RAISE EXCEPTION 'O administrador máximo da plataforma não pode ser alterado por esta operação.';
  END IF;

  IF NEW.role = 'admin'::public.app_role THEN
    SELECT id INTO target_user
    FROM auth.users
    WHERE id = NEW.user_id
      AND lower(coalesce(email, '')) = 'macroyetu@gmail.com'
      AND email_confirmed_at IS NOT NULL;

    IF target_user IS NULL THEN
      RAISE EXCEPTION 'Apenas a conta verificada macroyetu@gmail.com pode ser administradora máxima.';
    END IF;
  END IF;

  IF NEW.role = 'promoter'::public.app_role
     AND NOT EXISTS (
       SELECT 1
       FROM public.promoter_applications a
       WHERE a.user_id = NEW.user_id
         AND a.status = 'approved'
         AND a.promoter_signed_at IS NOT NULL
         AND length(trim(coalesce(a.promoter_signed_name, ''))) >= 3
         AND a.admin_signed_at IS NOT NULL
         AND length(trim(coalesce(a.admin_signed_name, ''))) >= 3
         AND jsonb_array_length(coalesce(a.document_paths, '[]'::jsonb)) >= 2
     ) THEN
    RAISE EXCEPTION 'A role de promotor só pode ser activada após aprovação da candidatura, entrega dos documentos e assinatura do contrato pelas duas partes.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_platform_admin_role() FROM PUBLIC, anon, authenticated;

-- A promoter may only be assigned to an event after the platform has
-- approved the promoter's completed application and signed the platform contract.
-- This closes the legacy path that granted the promoter role directly from
-- assign_event_promoter, bypassing promoter onboarding.

CREATE OR REPLACE FUNCTION public.assign_event_promoter(
  p_event uuid,
  p_promoter uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  event_row public.events;
  application_row public.promoter_applications;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_promoter IS NULL OR p_promoter = auth.uid() THEN
    RAISE EXCEPTION 'O administrador não pode ser o promotor do evento.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = p_promoter
  ) THEN
    RAISE EXCEPTION 'A conta indicada ainda não existe na MY Tickets.';
  END IF;

  SELECT *
  INTO application_row
  FROM public.promoter_applications
  WHERE user_id = p_promoter
    AND status = 'approved'
    AND promoter_signed_at IS NOT NULL
    AND length(trim(coalesce(promoter_signed_name, ''))) >= 3
    AND admin_signed_at IS NOT NULL
    AND length(trim(coalesce(admin_signed_name, ''))) >= 3
    AND jsonb_array_length(coalesce(document_paths, '[]'::jsonb)) >= 2
  ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só pode atribuir um promotor com candidatura aprovada, documentos entregues e contrato assinado pelas duas partes.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = p_promoter
      AND role IN ('admin', 'staff', 'consumer_support', 'promoter_support')
  ) THEN
    RAISE EXCEPTION 'Esta conta tem um perfil interno ou administrativo e não pode ser associada como promotor.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = p_promoter
      AND role = 'promoter'
  ) THEN
    RAISE EXCEPTION 'A candidatura está aprovada, mas a role de promotor ainda não foi activada pelo fluxo de aprovação.';
  END IF;

  SELECT *
  INTO event_row
  FROM public.events
  WHERE id = p_event
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento não encontrado.';
  END IF;

  IF event_row.published OR event_row.approval_status = 'approved' THEN
    RAISE EXCEPTION 'A atribuição do responsável deve ser feita antes da aprovação e publicação.';
  END IF;

  UPDATE public.events
  SET owner_id = p_promoter,
      promoter_assigned_by = auth.uid(),
      promoter_assigned_at = now()
  WHERE id = p_event;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_event_promoter(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_event_promoter(uuid, uuid) TO authenticated;
