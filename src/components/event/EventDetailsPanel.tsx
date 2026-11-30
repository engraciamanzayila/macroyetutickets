import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Contact, CreditCard, Globe, MapPin, Save, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import type { Json } from "@/integrations/supabase/types";

type EventDetails = {
  id: string;
  owner_id: string | null;
  name: string;
  description: string | null;
  category: string | null;
  event_date: string | null;
  event_time: string | null;
  venue: string | null;
  venue_latitude: number | null;
  venue_longitude: number | null;
  venue_place_id: string | null;
  city: string | null;
  organizer_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  whatsapp_phone: string | null;
  website_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  tiktok_url: string | null;
  payment_info: string | null;
  registration_fields: Json;
};

type FormState = Omit<EventDetails, "id" | "owner_id" | "registration_fields"> & {
  registration_institution: boolean;
};

const emptyForm = (event: EventDetails): FormState => ({
  name: event.name ?? "",
  description: event.description ?? "",
  category: event.category ?? "",
  event_date: event.event_date ?? "",
  event_time: event.event_time ?? "",
  venue: event.venue ?? "",
  venue_latitude: event.venue_latitude ?? null,
  venue_longitude: event.venue_longitude ?? null,
  venue_place_id: event.venue_place_id ?? null,
  city: event.city ?? "",
  organizer_name: event.organizer_name ?? "",
  contact_email: event.contact_email ?? "",
  contact_phone: event.contact_phone ?? "",
  whatsapp_phone: event.whatsapp_phone ?? "",
  website_url: event.website_url ?? "",
  instagram_url: event.instagram_url ?? "",
  facebook_url: event.facebook_url ?? "",
  tiktok_url: event.tiktok_url ?? "",
  payment_info: event.payment_info ?? "",
  registration_institution: Boolean(
    (event.registration_fields as { institution?: boolean } | null)?.institution,
  ),
});

function normalizeUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function validUrl(value: string) {
  if (!value.trim()) return true;
  try {
    const url = new URL(normalizeUrl(value)!);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function EventDetailsPanel({
  event,
  canEdit,
}: {
  event: EventDetails;
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState>(() => emptyForm(event));
  const [busy, setBusy] = useState(false);
  const [venueSuggestions, setVenueSuggestions] = useState<Array<{ id: string; label: string; name: string; city: string; latitude: number; longitude: number }>>([]);
  const [venueSearchBusy, setVenueSearchBusy] = useState(false);

  useEffect(() => {
    const query = form.venue.trim();
    if (query.length < 3) {
      setVenueSuggestions([]);
      setVenueSearchBusy(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setVenueSearchBusy(true);
      try {
        const params = new URLSearchParams({ q: [query, form.city.trim(), "Angola"].filter(Boolean).join(", "), limit: "6", lang: "pt", lat: "-8.8383", lon: "13.2344" });
        const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Pesquisa de locais indisponível");
        const data = await response.json() as { features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, unknown> }> };
        const suggestions = (data.features ?? []).flatMap((feature) => {
          const p = feature.properties ?? {};
          const coords = feature.geometry?.coordinates;
          if (!coords || typeof p.osm_id !== "number") return [];
          const name = String(p.name ?? p.street ?? p.city ?? "Local");
          const city = String(p.city ?? p.town ?? p.village ?? p.county ?? p.state ?? "");
          const details = [p.street, p.housenumber, p.district, city, p.state, p.country].filter((v): v is string => typeof v === "string" && v.length > 0);
          const label = [name, ...details.filter((v) => v !== name)].filter((v, i, a) => a.indexOf(v) === i).join(", ");
          return [{ id: `${String(p.osm_type ?? "osm")}:${String(p.osm_id)}`, label, name, city, latitude: coords[1], longitude: coords[0] }];
        });
        setVenueSuggestions(suggestions);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setVenueSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setVenueSearchBusy(false);
      }
    }, 450);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [form.venue, form.city]);

  useEffect(() => {
    setForm(emptyForm(event));
  }, [event]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    if (!canEdit) return toast.error("Só a Administração ou o Promotor responsável pode editar estes dados.");
    if (!form.name.trim()) return toast.error("O nome do evento é obrigatório.");
    if (form.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) {
      return toast.error("Indica um endereço de e-mail de contacto válido.");
    }
    const urls = [form.website_url, form.instagram_url, form.facebook_url, form.tiktok_url];
    if (urls.some((value) => !validUrl(value))) {
      return toast.error("Verifica os endereços do site e das redes sociais.");
    }

    setBusy(true);
    try {
      const existingFields =
        (event.registration_fields && typeof event.registration_fields === "object" && !Array.isArray(event.registration_fields)
          ? event.registration_fields
          : {}) as Record<string, Json>;
      const { error } = await supabase.from("events").update({
        name: form.name.trim(),
        description: form.description.trim() || null,
        category: form.category.trim() || null,
        event_date: form.event_date || null,
        event_time: form.event_time || null,
        venue: form.venue.trim() || null,
        venue_latitude: form.venue_latitude,
        venue_longitude: form.venue_longitude,
        venue_place_id: form.venue_place_id,
        city: form.city.trim() || null,
        organizer_name: form.organizer_name.trim() || null,
        contact_email: form.contact_email.trim().toLowerCase() || null,
        contact_phone: form.contact_phone.trim() || null,
        whatsapp_phone: form.whatsapp_phone.trim() || null,
        website_url: normalizeUrl(form.website_url),
        instagram_url: normalizeUrl(form.instagram_url),
        facebook_url: normalizeUrl(form.facebook_url),
        tiktok_url: normalizeUrl(form.tiktok_url),
        payment_info: form.payment_info.trim() || null,
        registration_fields: {
          ...existingFields,
          institution: form.registration_institution,
        } as Json,
      }).eq("id", event.id);
      if (error) throw error;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["event", event.id] }),
        qc.invalidateQueries({ queryKey: ["events"] }),
        qc.invalidateQueries({ queryKey: ["store-event"] }),
        qc.invalidateQueries({ queryKey: ["store-events"] }),
      ]);
      toast.success("Dados do evento actualizados.");
    } catch (error) {
      toast.error("Não foi possível guardar os dados: " + (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, key: keyof FormState, placeholder = "", type = "text") => {
    const inputId = `event-${String(key)}`;
    return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>{label}</Label>
      <Input
        id={inputId}
        type={type}
        disabled={!canEdit || busy}
        value={String(form[key] ?? "")}
        placeholder={placeholder}
        onChange={(event) => set(key, event.target.value as FormState[typeof key])}
      />
    </div>
    );
  };

  return (
    <section className="max-w-5xl space-y-5">
      <div className="rounded-2xl border bg-card p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-3"><Globe className="h-5 w-5 text-primary" /></div>
          <div>
            <h2 className="text-lg font-bold">Dados públicos do evento</h2>
            <p className="mt-1 text-sm text-muted-foreground">Informações apresentadas na loja pública da MY Tickets. As alterações não mudam a aprovação nem publicam ou retiram o evento da loja.</p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-primary" /><h3 className="font-semibold">Informações gerais</h3></div>
        <div className="grid gap-4 md:grid-cols-2">
          {field("Nome do evento", "name", "Nome que aparece na loja")}
          {field("Categoria", "category", "Música, festival, conferência…")}
          {field("Data", "event_date", "", "date")}
          {field("Hora de início", "event_time", "", "time")}
          <div className="relative space-y-1.5">
            <Label htmlFor="event-venue">Local / recinto</Label>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="event-venue" disabled={!canEdit || busy} value={form.venue} placeholder="Pesquise o recinto, hotel, estádio ou endereço…" className="pl-9 pr-9" onChange={(e) => { setForm((current) => ({ ...current, venue: e.target.value, venue_latitude: null, venue_longitude: null, venue_place_id: null })); }} />
              {venueSearchBusy && <span className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-primary border-t-transparent" />}
            </div>
            {canEdit && venueSuggestions.length > 0 && form.venue.trim().length >= 3 && (
              <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-popover p-1 shadow-xl">
                {venueSuggestions.map((place) => (
                  <button key={place.id} type="button" className="flex w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => { setForm((current) => ({ ...current, venue: place.name, city: place.city || current.city, venue_latitude: place.latitude, venue_longitude: place.longitude, venue_place_id: place.id })); setVenueSuggestions([]); }}>
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span><span className="block font-medium">{place.name}</span><span className="text-xs text-muted-foreground">{place.label}</span></span>
                  </button>
                ))}
                <p className="px-3 py-1 text-[10px] text-muted-foreground">Sugestões cartográficas OpenStreetMap · Photon</p>
              </div>
            )}
            {form.venue_latitude !== null && form.venue_longitude !== null && (
              <a className="inline-flex items-center gap-1 text-xs text-primary hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${form.venue_latitude},${form.venue_longitude}`} target="_blank" rel="noreferrer"><MapPin className="h-3 w-3" /> Localização seleccionada · ver no Google Maps</a>
            )}
            <p className="text-xs text-muted-foreground">Escreva pelo menos 3 letras e escolha uma sugestão para guardar a localização exacta no mapa.</p>
          </div>
          {field("Cidade / província", "city", "Luanda")}
          {field("Organização / produtor", "organizer_name", "Nome da organização")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-description">Descrição pública</Label>
          <Textarea id="event-description" disabled={!canEdit || busy} rows={6} value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="Apresenta o evento, programação, principais atracções, regras e informações úteis para os participantes." />
          <p className="text-xs text-muted-foreground">Esta descrição aparece na página pública do evento e ajuda os participantes a perceber o que vão encontrar.</p>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2"><Contact className="h-5 w-5 text-primary" /><h3 className="font-semibold">Contactos públicos</h3></div>
        <p className="text-sm text-muted-foreground">Estes contactos ficam visíveis para quem consulta a página do evento. Não alteram o e-mail de acesso à conta do promotor.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {field("E-mail de contacto", "contact_email", "eventos@empresa.ao", "email")}
          {field("Telefone de contacto", "contact_phone", "+244 9XX XXX XXX", "tel")}
          {field("WhatsApp", "whatsapp_phone", "+244 9XX XXX XXX", "tel")}
          {field("Website", "website_url", "www.evento.ao", "url")}
          {field("Instagram", "instagram_url", "instagram.com/evento")}
          {field("Facebook", "facebook_url", "facebook.com/evento")}
          {field("TikTok", "tiktok_url", "tiktok.com/@evento")}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /><h3 className="font-semibold">Instruções de pagamento</h3></div>
        <p className="text-sm text-muted-foreground">Texto apresentado ao cliente depois de reservar, na página de confirmação da encomenda. Mantém as instruções actualizadas e claras.</p>
        <Textarea id="event-payment-info" disabled={!canEdit || busy} rows={4} value={form.payment_info} onChange={(event) => set("payment_info", event.target.value)} placeholder="Indica os métodos disponíveis e as instruções necessárias para efectuar o pagamento." />
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /><h3 className="font-semibold">Dados solicitados na reserva</h3></div>
        <label className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox disabled={!canEdit || busy} checked={form.registration_institution} onCheckedChange={(checked) => set("registration_institution", Boolean(checked))} />
          <span className="text-sm"><span className="block font-medium">Solicitar instituição / empresa</span><span className="text-xs text-muted-foreground">Adiciona um campo para o participante indicar a instituição ou empresa na reserva.</span></span>
        </label>
      </div>

      {canEdit ? (
        <div className="flex justify-end">
          <Button disabled={busy} onClick={() => void save()}><Save className="h-4 w-4" />{busy ? "A guardar…" : "Guardar dados do evento"}</Button>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Só a Administração e o Promotor associado a este evento podem editar estes dados.</p>
      )}
    </section>
  );
}
