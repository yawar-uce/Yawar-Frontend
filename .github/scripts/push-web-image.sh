#!/usr/bin/env bash
# Builds the web image for qa, scans it with Trivy (V-03) and pushes it to Amazon ECR as yawar/web:<commit SHA>
# (YAW-17). A tag that already exists is left as it is (ECR tags are immutable).
#
# The public URL is built into the app: PUBLIC_URL, or else https://yawar-qa-<ip>.sslip.io from the Elastic IP tagged
# Name=yawar-qa (Terraform of Yawar-Backend).
#
# Usage (from the repository root): TAG=<sha> AWS_REGION=<region> [PUBLIC_URL=https://<host>] <this script>
set -euo pipefail

TAG=${TAG:?TAG (the commit SHA) is required}
AWS_REGION=${AWS_REGION:?AWS_REGION is required}
export AWS_REGION
# Same Trivy as the backend, pinned by digest.
TRIVY_IMAGE=${TRIVY_IMAGE:-aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e}
TRIVY_CACHE_DIR=${TRIVY_CACHE_DIR:-$HOME/.cache/trivy}
repository=yawar/web

fail() { echo "::error::$*"; exit 1; }
summary() { echo "$1" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; }

account=$(aws sts get-caller-identity --query Account --output text) ||
  fail "The AWS lab credentials are invalid or expired. Start the lab, run 'make aws-secrets ENV=qa' in Yawar-Backend and re-run this job."
registry="$account.dkr.ecr.$AWS_REGION.amazonaws.com"

if out=$(aws ecr describe-images --repository-name "$repository" --image-ids "imageTag=$TAG" 2>&1); then
  echo "$repository:$TAG: already published"
  summary "\`$repository:$TAG\`: already published."
  exit 0
fi
case $out in
  *ImageNotFoundException*) ;;
  *RepositoryNotFoundException*) fail "ECR repository $repository does not exist in $AWS_REGION. Create it with Terraform (Yawar-Backend)." ;;
  *) fail "Could not query ECR repository $repository: $out" ;;
esac

url=${PUBLIC_URL:-}
if [ -z "$url" ]; then
  ip=$(aws ec2 describe-addresses --filters Name=tag:Name,Values=yawar-qa --query 'Addresses[0].PublicIp' --output text) ||
    fail "Could not look up the Elastic IP of qa."
  [[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] ||
    fail "No Elastic IP tagged Name=yawar-qa: apply the qa Terraform first, or set the variable PUBLIC_URL in the GitHub environment qa."
  url="https://yawar-qa-${ip//./-}.sslip.io"
fi
[[ $url =~ ^https://[A-Za-z0-9.-]+$ ]] || fail "PUBLIC_URL must be https://<host> without a path, not '$url'."

image="$repository:$TAG"
docker build --pull -f web/Dockerfile -t "$image" \
  --build-arg "VITE_API_URL=$url" --build-arg "VITE_KEYCLOAK_URL=$url/auth" \
  --build-arg VITE_KEYCLOAK_REALM=yawar-qa --build-arg VITE_KEYCLOAK_CLIENT_ID=yawar-web .

mkdir -p "$TRIVY_CACHE_DIR"
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$TRIVY_CACHE_DIR:/root/.cache/trivy" \
  "$TRIVY_IMAGE" image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "$image" ||
  fail "Trivy found HIGH/CRITICAL vulnerabilities with a fix in $image, or could not scan it."

aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
docker tag "$image" "$registry/$image"
docker push "$registry/$image"
echo "$image: built for $url, scanned and pushed"
summary "\`$image\`: built for $url, scanned and pushed."
