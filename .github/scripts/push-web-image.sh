#!/usr/bin/env bash
# Builds the web image, scans it with Trivy (V-03) and pushes it to Amazon ECR as yawar/web:<commit SHA> (YAW-17). The
# image holds no environment values (they are read at container start), so qa and production can run the same digest.
# A tag that already exists is left as it is (ECR tags are immutable).
# Monorepo (YAW-224): when the files that make the image did not change since the newest image, that image gets this
# tag too (same digest, no build). Yawar-Backend still finds yawar/web:<qa SHA> and Kubernetes pulls nothing new.
#
# Usage (from the repository root): TAG=<sha> AWS_REGION=<region> <this script>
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

# Files that end up in the web image (web/Dockerfile builds from the repository root).
web_inputs=(web shared scripts package.json package-lock.json tsconfig.base.json turbo.json .dockerignore)
newest=$(aws ecr describe-images --repository-name "$repository" --filter tagStatus=TAGGED \
  --query 'sort_by(imageDetails,&imagePushedAt)[-1].imageTags[0]' --output text 2>/dev/null || true)
if [[ $newest =~ ^[0-9a-f]{40}$ ]] && git cat-file -e "$newest^{commit}" 2>/dev/null &&
  git diff --quiet "$newest" "$TAG" -- "${web_inputs[@]}"; then
  manifest=$(aws ecr batch-get-image --repository-name "$repository" --image-ids "imageTag=$newest" \
    --query 'images[0].imageManifest' --output text)
  media_type=$(aws ecr batch-get-image --repository-name "$repository" --image-ids "imageTag=$newest" \
    --query 'images[0].imageManifestMediaType' --output text)
  aws ecr put-image --repository-name "$repository" --image-tag "$TAG" --image-manifest "$manifest" \
    --image-manifest-media-type "$media_type" >/dev/null
  echo "$repository:$TAG: web unchanged since ${newest:0:7}, same image tagged again (no build)"
  summary "\`$repository:$TAG\`: web unchanged since \`${newest:0:7}\`: the same image was tagged again, nothing built."
  exit 0
fi

image="$repository:$TAG"
docker build --pull -f web/Dockerfile -t "$image" .

mkdir -p "$TRIVY_CACHE_DIR"
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$TRIVY_CACHE_DIR:/root/.cache/trivy" \
  "$TRIVY_IMAGE" image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "$image" ||
  fail "Trivy found HIGH/CRITICAL vulnerabilities with a fix in $image, or could not scan it."

aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
docker tag "$image" "$registry/$image"
docker push "$registry/$image"
echo "$image: built, scanned and pushed"
summary "\`$image\`: built, scanned and pushed."
