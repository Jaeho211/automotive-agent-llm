# Training image; not a serving image. Both base references may be overridden.
ARG BASE_IMAGE=nvcr.io/nvidia/pytorch:25.11-py3
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS node_runtime
FROM ${BASE_IMAGE}
USER root
WORKDIR /workspace
# Node is required for the dependency-free JS planner/validator. npm is not used.
COPY --from=node_runtime /usr/local/bin/node /usr/local/bin/node
RUN set -eu; if ! command -v git >/dev/null; then \
      apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*; \
    fi; node --version; git --version
COPY requirements.txt /tmp/automotive-requirements.txt
# Keep NVIDIA's existing constraints; additionally prohibit replacement of its
# torch family. Fail on incompatible requirements instead of removing constraints.
RUN python -c 'import importlib.metadata as m; print("\n".join(d.metadata["Name"]+"=="+d.version for d in m.distributions() if d.metadata["Name"].lower() in {"torch","torchvision","torchaudio"}))' > /tmp/automotive-torch-constraints.txt \
    && test -s /tmp/automotive-torch-constraints.txt \
    && python -c 'import torch; print(torch.__version__,torch.version.cuda)' > /tmp/automotive-torch-before.txt \
    && python -m pip install --no-cache-dir -c /tmp/automotive-torch-constraints.txt -r /tmp/automotive-requirements.txt \
    && python -m pip check \
    && python -c 'import torch; print(torch.__version__,torch.version.cuda)' > /tmp/automotive-torch-after.txt \
    && diff /tmp/automotive-torch-before.txt /tmp/automotive-torch-after.txt
RUN python -c 'import torch, transformers, trl, accelerate, datasets, trackio, lm_eval, yaml, huggingface_hub, safetensors; from transformers import AutoModelForImageTextToText, AutoTokenizer; from trl import SFTTrainer, SFTConfig; print(torch.__version__,torch.version.cuda,transformers.__version__,trl.__version__)' \
    && mkdir -p /opt/automotive \
    && python -m pip freeze > /opt/automotive/pip-freeze.txt
# Do not launch a service or embed model/data/credentials in the image.
ENTRYPOINT []
CMD ["/bin/bash"]
