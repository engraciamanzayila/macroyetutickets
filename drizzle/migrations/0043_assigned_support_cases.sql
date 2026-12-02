-- Assignment-scoped support work queues.
-- This migration is committed for isolated review only; do not apply to production
-- until the complete application flow and RLS tests have been reviewed.

CREATE TABLE IF NOT EXISTS public.support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_type text NOT NULL CHECK (case_type IN ('customer_order', 'promoter_application')),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 180),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 5000),
  customer_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  promoter_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.orders(id) ON DELETE RESTRICT,
  application_id uuid REFERENCES public.promoter_applications(id) ON DELETE RESTRICT,
  assigned_to uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  assigned_role public.app_role,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'waiting_internal', 'resolved', 'closed')),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_cases_assignment_pair_check CHECK (
    (assigned_to IS NULL AND assigned_role IS NULL)
    OR (assigned_to IS NOT NULL AND assigned_role IS NOT NULL)
  ),
  CONSTRAINT support_cases_assignment_role_check CHECK (
    assigned_role IS NULL
    OR (case_type = 'customer_order' AND assigned_role = 'consumer_support'::public.app_role)
    OR (case_type = 'promoter_application' AND assigned_role = 'promoter_support'::public.app_role)
  ),
  CONSTRAINT support_cases_subject_check CHECK (
    (case_type = 'customer_order'
      AND order_id IS NOT NULL
      AND promoter_user_id IS NULL AND application_id IS NULL)
    OR
    (case_type = 'promoter_application'
      AND promoter_user_id IS NOT NULL AND application_id IS NOT NULL
      AND customer_user_id IS NULL AND order_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS support_cases_assignee_queue_idx
  ON public.support_cases (assigned_to, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_cases_customer_idx
  ON public.support_cases (customer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_cases_promoter_idx
  ON public.support_cases (promoter_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_cases_order_idx
  ON public.support_cases (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS support_cases_application_idx
  ON public.support_cases (application_id) WHERE application_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.support_case_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.support_cases(id) ON DELETE RESTRICT,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 5000),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_case_messages_case_created_idx
  ON public.support_case_messages (case_id, created_at);

ALTER TABLE public.support_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_case_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.support_cases TO authenticated;
GRANT SELECT, INSERT ON public.support_case_messages TO authenticated;

DROP POLICY IF EXISTS "consumer support read orders" ON public.orders;
DROP POLICY IF EXISTS "consumer support read items" ON public.order_items;
DROP POLICY IF EXISTS "promoter support read profiles" ON public.profiles;

CREATE POLICY "support cases participants read assigned or owned"
ON public.support_cases
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR (
    assigned_to = (SELECT auth.uid())
    AND (
      (assigned_role = 'consumer_support'::public.app_role
        AND public.has_role(auth.uid(), 'consumer_support'::public.app_role))
      OR
      (assigned_role = 'promoter_support'::public.app_role
        AND public.has_role(auth.uid(), 'promoter_support'::public.app_role))
    )
  )
  OR customer_user_id = (SELECT auth.uid())
  OR promoter_user_id = (SELECT auth.uid())
);

CREATE POLICY "support cases create own or admin"
ON public.support_cases
FOR INSERT TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR (
    created_by = (SELECT auth.uid())
    AND assigned_to IS NULL AND assigned_role IS NULL
    AND status = 'open' AND priority = 'normal'
    AND (
      (case_type = 'customer_order'
        AND customer_user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1 FROM public.orders o
          WHERE o.id = order_id AND o.buyer_user_id = (SELECT auth.uid())
        ))
      OR
      (case_type = 'promoter_application'
        AND promoter_user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1 FROM public.promoter_applications a
          WHERE a.id = application_id AND a.user_id = (SELECT auth.uid())
        ))
    )
  )
);

CREATE POLICY "support cases admin or assigned update"
ON public.support_cases
FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR (
    assigned_to = (SELECT auth.uid())
    AND (
      (assigned_role = 'consumer_support'::public.app_role
        AND public.has_role(auth.uid(), 'consumer_support'::public.app_role))
      OR
      (assigned_role = 'promoter_support'::public.app_role
        AND public.has_role(auth.uid(), 'promoter_support'::public.app_role))
    )
  )
)
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR (
    assigned_to = (SELECT auth.uid())
    AND (
      (assigned_role = 'consumer_support'::public.app_role
        AND public.has_role(auth.uid(), 'consumer_support'::public.app_role))
      OR
      (assigned_role = 'promoter_support'::public.app_role
        AND public.has_role(auth.uid(), 'promoter_support'::public.app_role))
    )
  )
);

CREATE OR REPLACE FUNCTION public.guard_support_case_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  linked_user_id uuid;
BEGIN
  NEW.updated_at := now();

  IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = NEW.assigned_to AND ur.role = NEW.assigned_role
  ) THEN
    RAISE EXCEPTION 'O atendimento só pode ser atribuído a uma pessoa que tenha a função de apoio correspondente.';
  END IF;

  IF NEW.case_type = 'customer_order' THEN
    SELECT o.buyer_user_id INTO linked_user_id
    FROM public.orders o WHERE o.id = NEW.order_id;
    IF NOT FOUND OR linked_user_id IS DISTINCT FROM NEW.customer_user_id THEN
      RAISE EXCEPTION 'A encomenda indicada não pertence ao cliente associado ao atendimento.';
    END IF;
  ELSIF NEW.case_type = 'promoter_application' THEN
    SELECT a.user_id INTO linked_user_id
    FROM public.promoter_applications a WHERE a.id = NEW.application_id;
    IF NOT FOUND OR linked_user_id IS DISTINCT FROM NEW.promoter_user_id THEN
      RAISE EXCEPTION 'A candidatura indicada não pertence ao promotor associado ao atendimento.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT public.has_role(auth.uid(), 'admin'::public.app_role)
      AND (
        NEW.case_type IS DISTINCT FROM OLD.case_type
        OR NEW.customer_user_id IS DISTINCT FROM OLD.customer_user_id
        OR NEW.promoter_user_id IS DISTINCT FROM OLD.promoter_user_id
        OR NEW.order_id IS DISTINCT FROM OLD.order_id
        OR NEW.application_id IS DISTINCT FROM OLD.application_id
        OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
        OR NEW.assigned_role IS DISTINCT FROM OLD.assigned_role
        OR NEW.created_by IS DISTINCT FROM OLD.created_by
        OR NEW.priority IS DISTINCT FROM OLD.priority
      )
    THEN
      RAISE EXCEPTION 'A equipa de apoio não pode alterar a atribuição, o titular ou a prioridade do atendimento.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_support_case_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_support_case_update ON public.support_cases;
CREATE TRIGGER guard_support_case_update
BEFORE INSERT OR UPDATE ON public.support_cases
FOR EACH ROW EXECUTE FUNCTION public.guard_support_case_update();

CREATE POLICY "support case messages participants read"
ON public.support_case_messages
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.id = case_id
      AND (
        public.has_role(auth.uid(), 'admin'::public.app_role)
        OR sc.assigned_to = (SELECT auth.uid())
        OR (
          visibility = 'public'
          AND (
            sc.customer_user_id = (SELECT auth.uid())
            OR sc.promoter_user_id = (SELECT auth.uid())
          )
        )
      )
  )
);

CREATE POLICY "support case messages participants send"
ON public.support_case_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.id = case_id
      AND (
        public.has_role(auth.uid(), 'admin'::public.app_role)
        OR sc.assigned_to = (SELECT auth.uid())
        OR (
          visibility = 'public'
          AND (
            sc.customer_user_id = (SELECT auth.uid())
            OR sc.promoter_user_id = (SELECT auth.uid())
          )
        )
      )
  )
);

CREATE POLICY "consumer support read assigned orders"
ON public.orders
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.order_id = orders.id
      AND sc.case_type = 'customer_order'
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'consumer_support'::public.app_role
      AND public.has_role(auth.uid(), 'consumer_support'::public.app_role)
  )
);

CREATE POLICY "consumer support read assigned order items"
ON public.order_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.orders o
    JOIN public.support_cases sc ON sc.order_id = o.id
    WHERE o.id = order_items.order_id
      AND sc.case_type = 'customer_order'
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'consumer_support'::public.app_role
      AND public.has_role(auth.uid(), 'consumer_support'::public.app_role)
  )
);

CREATE POLICY "consumer support read assigned order tickets"
ON public.tickets
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.order_id = tickets.order_id
      AND sc.case_type = 'customer_order'
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'consumer_support'::public.app_role
      AND public.has_role(auth.uid(), 'consumer_support'::public.app_role)
  )
);

CREATE POLICY "promoter support read assigned profiles"
ON public.profiles
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.promoter_user_id = profiles.id
      AND sc.case_type = 'promoter_application'
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'promoter_support'::public.app_role
      AND public.has_role(auth.uid(), 'promoter_support'::public.app_role)
  )
);

CREATE POLICY "promoter support read assigned applications"
ON public.promoter_applications
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.application_id = promoter_applications.id
      AND sc.case_type = 'promoter_application'
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'promoter_support'::public.app_role
      AND public.has_role(auth.uid(), 'promoter_support'::public.app_role)
  )
);

DROP POLICY IF EXISTS "promoter messages participants read" ON public.promoter_messages;
DROP POLICY IF EXISTS "promoter messages owner or admin send" ON public.promoter_messages;

CREATE POLICY "promoter messages participants read"
ON public.promoter_messages
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR EXISTS (
    SELECT 1 FROM public.promoter_applications a
    WHERE a.id = promoter_messages.application_id
      AND a.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1 FROM public.support_cases sc
    WHERE sc.application_id = promoter_messages.application_id
      AND sc.assigned_to = (SELECT auth.uid())
      AND sc.assigned_role = 'promoter_support'::public.app_role
      AND public.has_role(auth.uid(), 'promoter_support'::public.app_role)
  )
);

CREATE POLICY "promoter messages owner admin or assigned support send"
ON public.promoter_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR EXISTS (
      SELECT 1 FROM public.promoter_applications a
      WHERE a.id = promoter_messages.application_id
        AND a.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.support_cases sc
      WHERE sc.application_id = promoter_messages.application_id
        AND sc.assigned_to = (SELECT auth.uid())
        AND sc.assigned_role = 'promoter_support'::public.app_role
        AND public.has_role(auth.uid(), 'promoter_support'::public.app_role)
    )
  )
);
