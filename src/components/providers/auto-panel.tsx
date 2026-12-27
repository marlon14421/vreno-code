/**
 * Settings of the Auto model: one model per message, or several models that share the work.
 */

import { ModelIcon } from "@/components/providers/model-icon"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { AUTO, resolveRole, ROLES } from "@/lib/auto"
import { autoCandidates, useApp, useSelection } from "@/lib/store"
import type { Role, RoleChoice } from "@/lib/types"

const SEPARATOR = "\n"

export function AutoPanel({ onClose }: { onClose: () => void }) {
  const { providerId } = useSelection()
  const routing = useApp((state) => state.routing)
  const update = useApp((state) => state.updateRouting)
  const selectAuto = useApp((state) => state.selectAuto)
  const isActive = providerId === AUTO
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-1">
            <p className="font-medium">Auto</p>
            <p className="text-xs text-muted-foreground">
              Picks the best model for each message from all your connected
              providers. Providers with a used up limit are skipped.
            </p>
          </div>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="several">Use several models</FieldLabel>
              <FieldDescription className="text-xs">
                Every step of a bigger task gets its own model.
              </FieldDescription>
            </FieldContent>
            <Switch
              id="several"
              checked={routing.several}
              onCheckedChange={(several) => update({ several })}
            />
          </Field>
          {routing.several &&
            (Object.keys(ROLES) as Role[]).map((role) => (
              <RoleRow key={role} role={role} choice={routing.roles[role]} />
            ))}
        </div>
      </ScrollArea>
      <div className="border-t p-2">
        <Button
          size="sm"
          className="w-full"
          disabled={isActive}
          onClick={() => {
            selectAuto()
            onClose()
          }}
        >
          {isActive ? "Auto is on" : "Use Auto"}
        </Button>
      </div>
    </div>
  )
}

function RoleRow({ role, choice }: { role: Role; choice: RoleChoice }) {
  const providers = useApp((state) => state.providers)
  const status = useApp((state) => state.status)
  const disabledProviders = useApp((state) => state.disabledProviders)
  const catalogs = useApp((state) => state.catalogs)
  const limits = useApp((state) => state.limits)
  const roles = useApp((state) => state.routing.roles)
  const update = useApp((state) => state.updateRouting)
  const options = autoCandidates({
    providers,
    status,
    disabledProviders,
    catalogs,
    limits,
  })
  const found = resolveRole(role, choice, options)
  const value =
    typeof choice === "string"
      ? choice
      : `${choice.providerId}${SEPARATOR}${choice.modelId}`
  const { label, description } = ROLES[role]

  const change = (next: string | null) => {
    if (!next) return
    const [providerId, modelId] = next.split(SEPARATOR)
    const picked: RoleChoice =
      next === "auto" || next === "off" ? next : { providerId, modelId }
    update({ roles: { ...roles, [role]: picked } })
  }

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={`role-${role}`}>{label}</FieldLabel>
        <FieldDescription className="text-xs">{description}</FieldDescription>
      </FieldContent>
      <Select value={value} onValueChange={change}>
        <SelectTrigger id={`role-${role}`} size="sm" className="w-44">
          <span className="flex min-w-0 items-center gap-1.5">
            {found ? (
              <>
                <ModelIcon
                  model={`${found.model.id} ${found.model.name}`}
                  providerId={found.providerId}
                />
                <span className="truncate">
                  {choice === "auto" && (
                    <span className="text-muted-foreground">Auto · </span>
                  )}
                  {found.model.name}
                </span>
              </>
            ) : (
              "Off"
            )}
          </span>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="auto">Auto</SelectItem>
            {role !== "code" && <SelectItem value="off">Off</SelectItem>}
          </SelectGroup>
          {providers
            .filter(({ id }) =>
              options.some(({ providerId }) => providerId === id)
            )
            .map(({ id, name }) => (
              <SelectGroup key={id}>
                <SelectLabel>{name}</SelectLabel>
                {options
                  .filter(({ providerId }) => providerId === id)
                  .map(({ model }) => (
                    <SelectItem
                      key={model.id}
                      value={`${id}${SEPARATOR}${model.id}`}
                    >
                      <ModelIcon
                        model={`${model.id} ${model.name}`}
                        providerId={id}
                      />
                      {model.name}
                    </SelectItem>
                  ))}
              </SelectGroup>
            ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
