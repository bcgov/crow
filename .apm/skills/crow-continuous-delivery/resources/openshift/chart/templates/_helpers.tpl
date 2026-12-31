{{- define "crow-stateless.selectorLabels" -}}
app.kubernetes.io/name: crow-stateless
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}

{{- define "crow-stateless.podLabels" -}}
{{- range $key, $value := .Values.podLabels }}
{{ $key | quote }}: {{ $value | quote }}
{{- end -}}
{{- end -}}

{{- define "crow-stateless.labels" -}}
{{ include "crow-stateless.selectorLabels" . }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | quote }}
{{- end -}}
