# AWS OIDC & GitHub Actions Setup

This guide configures passwordless deployment from GitHub Actions (`chetan-in/Processing-pipeline`, branch `main`) to AWS in `ap-south-1`.

## 1. Create the GitHub OIDC Identity Provider (one-time per AWS account)
```bash
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1
```

## 2. Create the IAM Deploy Role
Save the trust policy as `trust-policy.json` (replace `<AWS_ACCOUNT_ID>`):
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::<AWS_ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
        },
        "StringLike": {
          "token.actions.githubusercontent.com:sub": "repo:chetan-in/Processing-pipeline:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

Create the role:
```bash
aws iam create-role \
  --role-name github-actions-file-utility-deploy \
  --assume-role-policy-document file://trust-policy.json
```

Attach deployment permissions scoped to CloudFormation, S3, Lambda, API Gateway, CloudFront, and IAM (for SAM execution roles). For an initial personal MVP, you can attach least-privilege inline policies covering:
- `cloudformation:*`
- `s3:*` (for `file-utility-*` and `aws-sam-cli-managed-default-*`)
- `lambda:*` (for `file-utility-*`)
- `apigateway:*`
- `cloudfront:*`
- `ecr:*` *(needed for the Phase 10B Python OpenCV `WatermarkWorkerFunction` container image pushed via `sam deploy --resolve-image-repos`)*
- `iam:CreateRole`, `iam:DeleteRole`, `iam:AttachRolePolicy`, `iam:DetachRolePolicy`, `iam:PutRolePolicy`, `iam:DeleteRolePolicy`, `iam:GetRole`, `iam:GetRolePolicy`, `iam:PassRole`, `iam:TagRole`

## 3. Add GitHub Repository Secret
In **GitHub → Settings → Secrets and variables → Actions**, add:
- **Name:** `AWS_DEPLOY_ROLE_ARN`
- **Value:** `arn:aws:iam::<AWS_ACCOUNT_ID>:role/github-actions-file-utility-deploy`

## 4. Push to `main`
Every push to `main` will automatically build both Lambdas (`sharp` compiled for Linux `arm64`), deploy `infra/template.yaml` via SAM, build the React frontend with `VITE_API_URL`, sync it to S3, and invalidate CloudFront.
