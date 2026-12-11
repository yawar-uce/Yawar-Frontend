import { CircleAlert, CircleCheck, CircleX, Inbox, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Isotype } from '../brand/Isotype';
import { Logo, type LogoSize } from '../brand/Logo';
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Icon,
  Modal,
  Select,
  Skeleton,
  Table,
  TextInput,
  type AlertTone,
  type ButtonSize,
  type ButtonVariant,
  type TableColumn,
} from '../ui';
import './designSystem.css';

const ISOTYPE_SIZES: ReadonlyArray<number> = [16, 48, 128];
const LOGO_SIZES: ReadonlyArray<LogoSize> = ['sm', 'md', 'lg'];

/** Icons used so far, with their Lucide name. Add a row when a component starts using a new one. */
const ICONS_IN_USE: ReadonlyArray<{ name: string; icon: LucideIcon; usage: string }> = [
  { name: 'Info', icon: Info, usage: 'Aviso informativo' },
  { name: 'CircleCheck', icon: CircleCheck, usage: 'Aviso de éxito' },
  { name: 'TriangleAlert', icon: TriangleAlert, usage: 'Aviso de advertencia' },
  { name: 'CircleX', icon: CircleX, usage: 'Aviso de peligro' },
  { name: 'X', icon: X, usage: 'Cerrar aviso y diálogo' },
  { name: 'CircleAlert', icon: CircleAlert, usage: 'Estado de error' },
  { name: 'Inbox', icon: Inbox, usage: 'Estado vacío' },
];

interface Swatch {
  /** CSS custom property, shown as the name. */
  token: string;
  role: string;
}

const SWATCHES: ReadonlyArray<Swatch> = [
  { token: '--bg', role: 'Fondo de la página' },
  { token: '--surface', role: 'Tarjetas y paneles' },
  { token: '--text', role: 'Texto principal' },
  { token: '--text-muted', role: 'Texto secundario' },
  { token: '--accent', role: 'Acción principal' },
  { token: '--accent-text', role: 'Texto con acento' },
  { token: '--border-strong', role: 'Bordes de controles' },
  { token: '--focus', role: 'Anillo de foco' },
  { token: '--success-bg', role: 'Éxito (fondo)' },
  { token: '--warning-bg', role: 'Advertencia (fondo)' },
  { token: '--danger-bg', role: 'Peligro (fondo)' },
  { token: '--info-bg', role: 'Información (fondo)' },
];

const TYPE_SCALE: ReadonlyArray<{ token: string; label: string; display?: boolean }> = [
  { token: '--step-3', label: 'Paso 3, títulos de página', display: true },
  { token: '--step-2', label: 'Paso 2, títulos de sección', display: true },
  { token: '--step-1', label: 'Paso 1, subtítulos', display: true },
  { token: '--step-0', label: 'Paso 0, texto base' },
  { token: '--step--1', label: 'Paso -1, texto auxiliar' },
];

const VARIANTS: ReadonlyArray<{ variant: ButtonVariant; label: string }> = [
  { variant: 'primary', label: 'Principal' },
  { variant: 'secondary', label: 'Secundario' },
  { variant: 'ghost', label: 'Fantasma' },
  { variant: 'danger', label: 'Peligro' },
];
const SIZES: ReadonlyArray<{ size: ButtonSize; label: string }> = [
  { size: 'md', label: 'Mediano' },
  { size: 'lg', label: 'Grande' },
];
const TONES: ReadonlyArray<{ tone: AlertTone; title: string }> = [
  { tone: 'info', title: 'Información' },
  { tone: 'success', title: 'Éxito' },
  { tone: 'warning', title: 'Advertencia' },
  { tone: 'danger', title: 'Peligro' },
];

interface PointRow {
  id: string;
  point: string;
  open: string;
}

interface CampaignRow extends PointRow {
  city: string;
  address: string;
  capacity: number;
  booked: number;
  contact: string;
  notes: string;
}

const POINT_COLUMNS: ReadonlyArray<TableColumn<PointRow>> = [
  { key: 'point', header: 'Punto' },
  { key: 'open', header: 'Horario' },
];
const POINT_ROWS: ReadonlyArray<PointRow> = [
  { id: 'a', point: 'Punto Centro', open: '08:00' },
  { id: 'b', point: 'Punto Norte', open: '09:00' },
];

const CAMPAIGN_COLUMNS: ReadonlyArray<TableColumn<CampaignRow>> = [
  { key: 'point', header: 'Punto' },
  { key: 'city', header: 'Ciudad' },
  { key: 'address', header: 'Dirección' },
  { key: 'open', header: 'Horario de atención' },
  { key: 'capacity', header: 'Cupos', numeric: true },
  { key: 'booked', header: 'Reservados', numeric: true },
  { key: 'contact', header: 'Contacto' },
  { key: 'notes', header: 'Observaciones' },
];
const CAMPAIGN_ROWS: ReadonlyArray<CampaignRow> = [
  {
    id: 'a',
    point: 'Punto Centro',
    city: 'Quito',
    address: 'Calle de ejemplo 123',
    open: '08:00 a 16:00',
    capacity: 40,
    booked: 12,
    contact: 'centro@example.test',
    notes: 'Datos de ejemplo',
  },
  {
    id: 'b',
    point: 'Punto Norte',
    city: 'Quito',
    address: 'Avenida de ejemplo 456',
    open: '09:00 a 17:00',
    capacity: 25,
    booked: 25,
    contact: 'norte@example.test',
    notes: 'Datos de ejemplo',
  },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="ds-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** Keeps the internal page out of search engines while it is mounted. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

/** Internal showcase of the base components (YAW-247). Sample data only; not linked from the navigation. */
export function DesignSystem() {
  useNoIndex();
  const [modalOpen, setModalOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [name, setName] = useState('');

  return (
    <>
      <h1>Sistema de diseño</h1>
      <p>Página interna con los componentes base en cada estado. Todos los datos son de ejemplo.</p>

      <Section id="ds-brand" title="Marca e íconos">
        <h3>Isotipo</h3>
        <p>
          Una gota de sangre con un pulso recortado en su cuerpo: <em>yawar</em> es sangre en kichwa y el pulso es la red
          que la lleva. Es de un solo color y toma el color del texto que la rodea.
        </p>
        <ul className="ds-brand-row">
          {ISOTYPE_SIZES.map((size) => (
            <li key={size} className="ds-brand-item">
              <Isotype className="ds-brand-mark" size={size} />
              <span>{size} px</span>
            </li>
          ))}
          <li className="ds-brand-item ds-brand-item--accent">
            <Isotype size={48} />
            <span>Sobre acento</span>
          </li>
        </ul>

        <h3>Logotipo</h3>
        <ul className="ds-brand-row">
          {LOGO_SIZES.map((size) => (
            <li key={size} className="ds-brand-item">
              <Logo size={size} />
              <span>Tamaño {size}</span>
            </li>
          ))}
        </ul>
        <p className="ds-note">
          Espacio libre: deja alrededor de la marca al menos la mitad del ancho de la gota. Tamaño mínimo: 16 px para el
          isotipo solo y 80 px de ancho para el logotipo completo. No la gires, no la deformes ni cambies sus colores
          fuera de los tokens.
        </p>

        <h3>Íconos</h3>
        <p>Biblioteca Lucide, importada ícono por ícono a través de <code>Icon</code>. Son decorativos salvo que lleven etiqueta.</p>
        <ul className="ds-icons">
          {ICONS_IN_USE.map(({ name, icon, usage }) => (
            <li key={name} className="ds-icon">
              <Icon icon={icon} size={24} />
              <span>
                <code>{name}</code>
                <br />
                {usage}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="ds-colors" title="Colores">
        <ul className="ds-swatches">
          {SWATCHES.map(({ token, role }) => (
            <li key={token} className="ds-swatch">
              <span className="ds-swatch__color" style={{ background: `var(${token})` }} aria-hidden="true" />
              <span>
                <code>{token}</code>
                <br />
                {role}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="ds-typography" title="Tipografía">
        {TYPE_SCALE.map(({ token, label, display }) => (
          <p
            key={token}
            className="ds-type"
            style={{
              fontSize: `var(${token})`,
              fontFamily: display ? 'var(--font-display)' : undefined,
            }}
          >
            {label}
          </p>
        ))}
      </Section>

      <Section id="ds-buttons" title="Botones">
        {SIZES.map(({ size, label: sizeLabel }) => (
          <div key={size} className="ds-row">
            {VARIANTS.map(({ variant, label }) => (
              <Button key={variant} variant={variant} size={size}>
                {label} {sizeLabel.toLowerCase()} <code>{variant}</code>
              </Button>
            ))}
          </div>
        ))}
        <div className="ds-row">
          <Button loading>Guardando</Button>
          <Button disabled>Deshabilitado</Button>
          <ButtonLink to="/" variant="secondary">
            Enlace como botón
          </ButtonLink>
        </div>
      </Section>

      <Section id="ds-forms" title="Campos de formulario">
        <div className="ds-stack">
          <TextInput
            label="Nombre de ejemplo"
            hint="Como aparece en tu documento."
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <TextInput label="Campo obligatorio" required defaultValue="" />
          <TextInput label="Campo con error" defaultValue="abc" error="Revisa este dato." />
          <Select label="Punto de donación" hint="Elige uno." defaultValue="centro">
            <option value="centro">Punto Centro</option>
            <option value="norte">Punto Norte</option>
          </Select>
          <Select label="Selector con error" error="Elige una opción." defaultValue="">
            <option value="">Selecciona</option>
            <option value="a">Opción A</option>
          </Select>
        </div>
      </Section>

      <Section id="ds-cards" title="Tarjetas">
        <Card as="article" heading="Tarjeta con título" headingLevel={3} footer={<Button size="md">Acción</Button>}>
          Contenido de ejemplo dentro de una tarjeta.
        </Card>
      </Section>

      <Section id="ds-alerts" title="Avisos">
        <div className="ds-stack">
          {TONES.map(({ tone, title }) => (
            <Alert key={tone} tone={tone} title={title}>
              Mensaje de ejemplo.
            </Alert>
          ))}
          {!dismissed && (
            <Alert tone="info" title="Aviso descartable" onDismiss={() => setDismissed(true)}>
              Puedes cerrar este aviso.
            </Alert>
          )}
        </div>
      </Section>

      <Section id="ds-tables" title="Tablas">
        <div className="ds-stack">
          <Table caption="Tabla angosta" columns={POINT_COLUMNS} rows={POINT_ROWS} getRowKey={(row) => row.id} rowHeaderKey="point" />
          <Table
            caption="Tabla ancha con desplazamiento"
            columns={CAMPAIGN_COLUMNS}
            rows={CAMPAIGN_ROWS}
            getRowKey={(row) => row.id}
            rowHeaderKey="point"
          />
        </div>
      </Section>

      <Section id="ds-modal" title="Diálogo">
        <Button variant="secondary" onClick={() => setModalOpen(true)}>
          Abrir diálogo
        </Button>
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title="Diálogo de ejemplo"
          description="Esta acción es solo una demostración."
          footer={
            <>
              <Button variant="ghost" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={() => setModalOpen(false)}>Aceptar</Button>
            </>
          }
        >
          Contenido del diálogo.
        </Modal>
      </Section>

      <Section id="ds-states" title="Estados">
        <div className="ds-stack">
          <EmptyState
            headingLevel={3}
            title="No hay citas"
            description="Cuando reserves una cita aparecerá aquí."
            action={<Button variant="secondary">Reservar cita</Button>}
          />
          <LoadingState />
          <div className="ds-stack" aria-hidden="true">
            <Skeleton width="60%" />
            <Skeleton />
            <Skeleton width="80%" />
          </div>
          <ErrorState
            headingLevel={3}
            detail={retries > 0 ? `Reintentos: ${retries}` : 'Intenta de nuevo en unos segundos.'}
            onRetry={() => setRetries((count) => count + 1)}
          />
        </div>
      </Section>
    </>
  );
}
