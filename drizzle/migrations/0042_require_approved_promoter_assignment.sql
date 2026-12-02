-- Enforce a single immutable platform administrator and prevent direct
-- promoter-role grants that bypass the approved application + signed contract.
-- Fail safely if the current data already contains an unexpected or duplicate
-- admin account; never silently transfer the protected platform identity.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.user_roles r
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.role = 'admin'::public.app_role
      AND (
        u.id IS NULL
        OR lower(coalesce(u.email, '')) <> 'macroyetu@gmail.com'
        OR u.email_confirmed_at IS NULL
      )
  ) THEN
    RAISE EXCEPTION 'Existe uma conta administrativa fora da identidade protegida. Corrija os dados antes de aplicar esta migration.';
  END IF;

  IF (
    SELECT count(*)
    FROM public.user_roles
    WHERE role = 'admin'::public.app_role
  ) > 1 THEN
    RAISE EXCEPTION 'Foram encontradas várias contas de administrador. A migration foi interrompida para evitar alterações automáticas.';
  END IF;

  IF (
    SELECT count(*)
    FROM public.user_roles r
    JOIN auth.users u ON u.id = r.user_id
    WHERE r.role = 'admin'::public.app_role
      AND lower(coalesce(u.email, '')) = 'macroyetu@gmail.com'
      AND u.email_confirmed_at IS NOT NULL
  ) <> 1 THEN
    RAISE EXCEPTION 'A conta verificada macroyetu@gmail.com precisa ter exactamente uma função de Administrador Máximo antes desta migration. Nenhuma alteração foi aplicada.';
  END IF;
END;
$migration$;

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_single_platform_admin_idx
  ON public.user_roles (role)
  WHERE role = 'admin'::public.app_role;

CREATE OR REPLACE FUNCTION public.guard_platform_admin_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  protected_admin_id uuid;
BEGIN
  SELECT id
    INTO protected_admin_id
  FROM auth.users
  WHERE lower(coalesce(email, '')) = 'macroyetu@gmail.com'
    AND email_confirmed_at IS NOT NULL
  ORDER BY created_at
  LIMIT 1;

  IF TG_OP = 'DELETE' THEN
    IF OLD.user_id = protected_admin_id OR OLD.role = 'admin'::public.app_role THEN
      RAISE EXCEPTION 'A conta do Administrador Máximo é única e não pode ser alterada ou removida por outros administradores.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id = protected_admin_id OR NEW.user_id = protected_admin_id
       OR OLD.role = 'admin'::public.app_role OR NEW.role = 'admin'::public.app_role THEN
      RAISE EXCEPTION 'A conta e a função do Administrador Máximo não podem ser alteradas por outros administradores.';
    END IF;
  ELSE
    IF NEW.user_id = protected_admin_id THEN
      RAISE EXCEPTION 'Nenhum papel adicional pode ser atribuído à conta protegida do Administrador Máximo.';
    END IF;
    IF NEW.role = 'admin'::public.app_role THEN
      RAISE EXCEPTION 'Só pode existir um Administrador Máximo: macroyetu@gmail.com.';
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
         AND CASE
           WHEN jsonb_typeof(coalesce(a.document_paths, '[]'::jsonb)) = 'array'
           THEN jsonb_array_length(coalesce(a.document_paths, '[]'::jsonb)) >= 2
           ELSE false
         END
     ) THEN
    RAISE EXCEPTION 'A função de promotor só pode ser activada após aprovação da candidatura, entrega dos documentos e assinatura do contrato pelas duas partes.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_platform_admin_role() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_platform_admin_role ON public.user_roles;
CREATE TRIGGER guard_platform_admin_role
BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
FOR EACH ROW EXECUTE FUNCTION public.guard_platform_admin_role();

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
    AND CASE
      WHEN jsonb_typeof(coalesce(document_paths, '[]'::jsonb)) = 'array'
      THEN jsonb_array_length(coalesce(document_paths, '[]'::jsonb)) >= 2
      ELSE false
    END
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
