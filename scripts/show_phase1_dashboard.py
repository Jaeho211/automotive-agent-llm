#!/usr/bin/env python3
"""Start the private, local-storage Trackio dashboard on a CPU host."""
import argparse
import inspect
import ipaddress
import os
from pathlib import Path

PROJECT = "automotive-agent-llm"

def options(host, port, allow_remote):
    address = ipaddress.ip_address(host)
    if address.version != 4:
        raise ValueError("use an explicit IPv4 bind address")
    if not address.is_loopback and not allow_remote:
        raise ValueError("non-loopback binding requires --allow-remote and approved network access")
    if not 1024 <= port <= 65535:
        raise ValueError("choose a non-privileged port (1024-65535)")
    return dict(project=PROJECT, host=host, server_port=port, share=False,
                open_browser=False, block_thread=True, mcp_server=False)

def validate_environment(env):
    unexpected = sorted(k for k,v in env.items()
                        if k.startswith("TRACKIO_") and k!="TRACKIO_DIR" and v)
    if unexpected:
        raise ValueError("remove inherited Trackio settings: " + ", ".join(unexpected))

def self_test():
    assert options("127.0.0.1",7860,False)["share"] is False
    assert options("0.0.0.0",7860,True)["mcp_server"] is False
    for args in [("0.0.0.0",7860,False),("10.0.0.1",7860,False),("127.0.0.1",80,False),("localhost",7860,False)]:
        try: options(*args)
        except ValueError: pass
        else: raise AssertionError("invalid option accepted")
    validate_environment({"TRACKIO_DIR":"/runs/trackio"})
    try: validate_environment({"TRACKIO_SERVER_URL":"example"})
    except ValueError: pass
    else: raise AssertionError("remote logging accepted")
    print("PASS: bind policy, port, local-only environment")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--host",default="127.0.0.1")
    p.add_argument("--port",type=int,default=7860)
    p.add_argument("--allow-remote",action="store_true",
                   help="explicitly permit non-loopback bind on an approved private network")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test: self_test();return
    try:
        kwargs=options(a.host,a.port,a.allow_remote)
        validate_environment(os.environ)
    except ValueError as e: p.error(str(e))
    path=os.environ.get("TRACKIO_DIR")
    if not path or not Path(path).is_dir():
        p.error("TRACKIO_DIR must be the existing shared training metric directory")
    # Set before importing Trackio/Gradio. No public sharing or Hub sync.
    os.environ.update(HF_HUB_OFFLINE="1",HF_HUB_DISABLE_TELEMETRY="1",
                      GRADIO_ANALYTICS_ENABLED="False",GRADIO_MCP_SERVER="False",
                      GRADIO_SHARE="False")
    import trackio
    supported=inspect.signature(trackio.show).parameters
    missing=set(kwargs)-set(supported)
    if missing:
        raise RuntimeError("Trackio version lacks required launch options: " + ", ".join(sorted(missing))
                           + "; use the tested training image/version")
    print("Trackio project:",PROJECT,"data:",path,flush=True)
    print("Bind:",a.host,"port:",a.port,"(private local storage; no public share)",flush=True)
    trackio.show(**kwargs)

if __name__=="__main__":
    main()
